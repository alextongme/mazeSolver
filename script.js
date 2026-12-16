const mazeCanvas = document.getElementById('maze');
const overlayCanvas = document.getElementById('overlay');
const refresh = document.getElementById('refresh');
const slider = document.getElementById('myRange');
const speedDisplay = document.getElementById('speed-display');
const resultValue = document.getElementById('result-value');

const ctx = mazeCanvas.getContext('2d');
const overlay = overlayCanvas.getContext('2d');

// A drawing queue: a timer plays it back one step per tick. cancel() stops it
// for good, even before its first tick, and drops what it had not drawn.
const makeDelayedExec = (time) => {
    const queue = [];
    let onDrain = null;

    const delayedPrint = (cb) => {
        queue.push(cb);
    };

    delayedPrint.onDrain = (cb) => { onDrain = cb; };

    const intervalId = setInterval(() => {
        if (queue.length) {
            const fn = queue.shift();
            fn();
        } else {
            clearInterval(intervalId);
            if (onDrain) onDrain();
        }
    }, time);

    // Draws the next queued step at once, if there is one, and says whether
    // there was. Reduced motion uses it to draw a whole race in one go, the
    // three searches still taking their steps by turns.
    delayedPrint.step = () => {
        if (!queue.length) return false;
        const fn = queue.shift();
        fn();
        return true;
    };

    delayedPrint.cancel = () => {
        clearInterval(intervalId);
        queue.length = 0;
        onDrain = null;
    };

    return delayedPrint;
};


let speed = 0;

// The three searches, in the order of the race board
const ALGOS = ['dfs', 'bfs', 'bds'];

// Each search's drawing queue, made by runMaze
let queues = [];

// The labyrinth is a circle cut from a MAZE_SIZE by MAZE_SIZE grid of cells,
// with the Minotaur at its centre and the way in on its rim. It is painted
// the way a vase painter would: walls are lines of glaze on the clay. All
// three searches run in the one maze at once, and a cell takes the colour of
// the first search to reach it: black glaze, added red or added white. A
// wall between two cells of black glaze is incised, cut back to the clay.
const MAZE_SIZE = 35;
const CELL = 28;                // a cell's width on the canvas
const PAD = CELL / 2;           // room round the maze for the walls' width
const CANVAS_SIZE = MAZE_SIZE * CELL + 2 * PAD;

// Two canvases. The lower one holds the walls and the painted cells. The
// overlay, redrawn every frame, holds what sits on top of them: the thread,
// the start and finish, and the searches' fronts.
for (const canvas of [mazeCanvas, overlayCanvas]) {
    canvas.width = CANVAS_SIZE;
    canvas.height = CANVAS_SIZE;
}

// The maze uses the palette in style.css (the --maze-* custom properties), so
// the page and the canvases share one set of colours. The fallbacks match
// style.css and are used where there is no stylesheet to read, as in the tests.
const cssColor = (name, fallback) => {
    if (typeof getComputedStyle !== 'function') return fallback;
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
};
const COLORS = {
    glaze: cssColor('--maze-glaze', '#170c06'),
    cut: cssColor('--maze-cut', '#c9763d'),
    thread: cssColor('--maze-thread', '#ecdcc0'),
    ink: cssColor('--maze-ink', '#170c06'),
    bull: cssColor('--maze-bull', '#e39457'),
    dfs: cssColor('--maze-dfs', '#170c06'),
    bfs: cssColor('--maze-bfs', '#8c2c1f'),
    bds: cssColor('--maze-bds', '#ecdcc0'),
};
// The searches whose colour is black glaze: walls between their cells are
// incised, and their fronts are ringed in clay
const DARK = new Set(['dfs']);

// Line widths, in cells. A painted wall wobbles a little, as a brush line does.
const WALL_WIDTH = 0.27;
const CUT_WIDTH = 0.14;
const WOBBLE = 0.15;

// The finish is the Minotaur seen from the front, in a 200 by 190 box,
// reserved in clay on a disc of glaze
const BULL_FACE = {
    horn: new Path2D('M64 72C30 68 12 42 20 8C30 36 48 50 74 54Z'),
    ear: new Path2D('M60 80C42 70 26 76 18 90C36 98 50 96 62 90Z'),
    head: new Path2D('M60 62C78 50 122 50 140 62C150 86 140 120 128 146C124 166 112 178 100 178C88 178 76 166 72 146C60 120 50 86 60 62Z'),
};
// Sizes in cells. A cell is only about 10px wide on screen, so the markers
// and fronts are drawn larger than a cell, each on a disc that lifts it off
// the maze.
const START_RADIUS = 0.55;
const FINISH_RADIUS = 1.45;
const FRONT_RADIUS = 0.8;
const RING_WIDTH = 0.26;

// The thread: added white with a glaze edge, narrower than a corridor
const THREAD_WIDTH = 0.3;
const THREAD_EDGE = 0.6;

const STEP_OFFSET = {
    up: [0, -1],
    down: [0, 1],
    left: [-1, 0],
    right: [1, 0],
};
const OPPOSITE_DIRECTION = {
    left: 'right',
    right: 'left',
    down: 'up',
    up: 'down'
};

const prefersReducedMotion = () =>
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// The centre of a cell, and a corner where four cells meet, in canvas pixels.
// Each corner is nudged by a fixed amount of its own, so walls wobble the same
// way every time they are drawn.
const cellCentre = (row, col) => [PAD + (col + 0.5) * CELL, PAD + (row + 0.5) * CELL];
const wobble = (a, b) => {
    let h = Math.imul(a + 977, 73856093) ^ Math.imul(b + 131, 19349663);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (((h >>> 0) % 1000) / 1000 - 0.5) * WOBBLE * CELL;
};
const corner = (row, col) => [PAD + col * CELL + wobble(row, col), PAD + row * CELL + wobble(col + 500, row)];

// The two corners each side of a cell runs between
const SIDE_CORNERS = {
    up: [[0, 0], [0, 1]],
    down: [[1, 0], [1, 1]],
    left: [[0, 0], [1, 0]],
    right: [[0, 1], [1, 1]],
};

const drawDisc = (ctx, x, y, radius, fill, ring = COLORS.ink, ringWidth = RING_WIDTH) => {
    ctx.beginPath();
    ctx.arc(x, y, radius * CELL, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = ringWidth * CELL;
    ctx.strokeStyle = ring;
    ctx.stroke();
};

// The finish: the bull's head from the front, reserved in clay on glaze
const drawFinish = (ctx, x, y) => {
    drawDisc(ctx, x, y, FINISH_RADIUS, COLORS.glaze, COLORS.thread, 0.2);
    const scale = (1.95 * CELL) / 200;
    ctx.save();
    ctx.translate(x - 100 * scale, y - 96 * scale);
    ctx.scale(scale, scale);
    ctx.fillStyle = COLORS.bull;
    for (const part of [BULL_FACE.horn, BULL_FACE.ear]) {
        ctx.fill(part);
        ctx.save();
        ctx.translate(200, 0);
        ctx.scale(-1, 1);
        ctx.fill(part);
        ctx.restore();
    }
    ctx.fill(BULL_FACE.head);
    ctx.restore();
};

// Ariadne's thread: the glaze edge first, then the white over it. It is
// stroked as separate segments, because the bidirectional search lays the
// route in two halves; round ends join them into one line.
const drawThread = (ctx, segments) => {
    if (!segments.length) return;
    ctx.lineCap = 'round';
    for (const [color, width] of [[COLORS.ink, THREAD_EDGE], [COLORS.thread, THREAD_WIDTH]]) {
        ctx.beginPath();
        for (const [x1, y1, x2, y2] of segments) {
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = width * CELL;
        ctx.stroke();
    }
};

class Maze {
    // options.round cuts the maze to a circle: the finish at its centre and
    // the start on its rim. Without it the maze is the whole square and both
    // ends are anywhere.
    constructor(size, ctx, delayedExec, { round = false } = {}) {
        this.delayedExec = delayedExec;
        this.ctx = ctx;
        this.round = round;
        this.size = size;
        this.grid = this.initializeGrid(size);
        if (round) {
            const middle = (size - 1) / 2;
            const radius = size / 2 - 0.2;
            for (let i = 0; i < size; i++) {
                for (let j = 0; j < size; j++) {
                    this.grid[i][j].inside = (i - middle) ** 2 + (j - middle) ** 2 <= radius ** 2;
                }
            }
            this.end = [Math.floor(size / 2), Math.floor(size / 2)];
            const rim = [];
            for (let i = 0; i < size; i++) {
                for (let j = 0; j < size; j++) {
                    if (!this.isInside(i, j)) continue;
                    const sides = Object.values(STEP_OFFSET).map(([dx, dy]) => this.isInside(i + dy, j + dx));
                    if (sides.includes(false)) rim.push([i, j]);
                }
            }
            this.rim = rim;
            this.start = rim[getRandomIndex(rim)] || this.end;
        } else {
            this.start = [getRandomIndex(this.grid[0]), getRandomIndex(this.grid[0])];
            this.end = [getRandomIndex(this.grid[0]), getRandomIndex(this.grid[0])];
            // The end is never the start cell, except on a 1x1 grid, which has no other
            while (size > 1 && this.end[0] === this.start[0] && this.end[1] === this.start[1]) {
                this.end = [getRandomIndex(this.grid[0]), getRandomIndex(this.grid[0])];
            }
        }
        this.nodesExplored = 0;

        // What is drawn. runMaze calls show() to say which search this is and
        // which race it runs in.
        this.algo = null;
        this.race = null;       // shared by the three searches: who painted each cell, and the thread
        this.drawn = 0;         // steps drawn so far
        this.onStep = null;     // called with this.drawn after each step drawn
        this.heads = [];        // one per front: two for the bidirectional search
        this.lastFrame = null;
        this.settled = false;   // the search is over: no fronts

        this.grid[this.start[0]][this.start[1]].start = true;
        this.grid[this.end[0]][this.end[1]].end = true;
    }

    static clone(maze, ctx, delayedExec) {
        const clonedMaze = new Maze(maze.size, ctx, delayedExec, { round: maze.round });
        clonedMaze.grid = maze.grid;
        clonedMaze.start = maze.start;
        clonedMaze.end = maze.end;
        return clonedMaze;
    }

    initializeGrid(size) {
        const newGrid = [];
        for (let i = 0; i < size; i++) {
            const row = [];
            for (let j = 0; j < size; j++) {
                row.push(new Node());
            }
            newGrid.push(row);
        }
        return newGrid;
    }

    // On the grid and inside the maze's outline
    isInside(row, col) {
        return row >= 0 && col >= 0 && row < this.size && col < this.size && this.grid[row][col].inside;
    }

    show(algo, race) {
        this.algo = algo;
        this.race = race;
        this.heads = Array.from({ length: algo === 'bds' ? 2 : 1 }, () => ({
            cell: null,   // the newest cell of this front, in canvas pixels
            target: null, // the cell the front is on its way to
            at: null,     // where the front is drawn
        }));
    }

    // The bare clay with every wall in glaze. The clay is the cup itself: the
    // canvas is left clear wherever nothing is painted.
    paint() {
        this.ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
        const walls = [];
        for (let i = 0; i < this.size; i++) {
            for (let j = 0; j < this.size; j++) {
                if (!this.isInside(i, j)) continue;
                // Each wall between two cells is drawn once, from the cell above
                // or to the left of it; the rim from the cell inside it
                for (const side of ['up', 'down', 'left', 'right']) {
                    const [dx, dy] = STEP_OFFSET[side];
                    const shared = (side === 'up' || side === 'left') && this.isInside(i + dy, j + dx);
                    if (!this.grid[i][j][side] && !shared) walls.push(this.wallLine(i, j, side));
                }
            }
        }
        this.strokeWalls(walls, COLORS.glaze, WALL_WIDTH);
    }

    wallLine(row, col, side) {
        const [[r1, c1], [r2, c2]] = SIDE_CORNERS[side];
        return [...corner(row + r1, col + c1), ...corner(row + r2, col + c2)];
    }

    strokeWalls(lines, color, width) {
        if (!lines.length) return;
        const ctx = this.ctx;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (const [x1, y1, x2, y2] of lines) {
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = width * CELL;
        ctx.stroke();
    }

    // Which search painted a cell, if any
    ownerOf(row, col) {
        return this.race.owner.get(this.positionToKey(row, col)) || null;
    }

    // Fills a cell in its search's colour, then paints again every wall of it
    // and of the cells round it: the fill covers the ends of their walls
    // where they meet at its corners. A wall is incised between two cells of
    // black glaze, and glaze everywhere else.
    paintCell(row, col) {
        this.ctx.fillStyle = COLORS[this.ownerOf(row, col)];
        this.ctx.fillRect(PAD + col * CELL, PAD + row * CELL, CELL, CELL);
        const seen = new Set();
        const glazed = [];
        const cut = [];
        for (let i = row - 1; i <= row + 1; i++) {
            for (let j = col - 1; j <= col + 1; j++) {
                if (!this.isInside(i, j)) continue;
                for (const side of ['up', 'down', 'left', 'right']) {
                    if (this.grid[i][j][side]) continue;
                    const [dx, dy] = STEP_OFFSET[side];
                    const key = side === 'down' || side === 'right' ? (i + dy) + ',' + (j + dx) + ',' + OPPOSITE_DIRECTION[side] : i + ',' + j + ',' + side;
                    if (seen.has(key)) continue;
                    seen.add(key);
                    const beyond = this.isInside(i + dy, j + dx) ? this.ownerOf(i + dy, j + dx) : null;
                    const dark = DARK.has(this.ownerOf(i, j)) && DARK.has(beyond);
                    (dark ? cut : glazed).push(this.wallLine(i, j, side));
                }
            }
        }
        this.strokeWalls(glazed, COLORS.glaze, WALL_WIDTH);
        this.strokeWalls(cut, COLORS.cut, CUT_WIDTH);
    }

    // One step of a search: the cell is painted in its colour if no search
    // reached it first, and the front moves on to it
    exploreStep(row, col) {
        this.drawn++;
        const key = this.positionToKey(row, col);
        if (!this.race.owner.has(key)) {
            this.race.owner.set(key, this.algo);
            this.paintCell(row, col);
        }
        // The bidirectional search takes its steps by turns, from the start
        // and from the finish, so its two fronts take the steps by turns too
        if (this.heads.length) this.heads[(this.drawn - 1) % this.heads.length].cell = cellCentre(row, col);
        if (this.onStep) this.onStep(this.drawn);
    }

    // The search is over: its fronts leave
    settle() {
        this.settled = true;
    }

    // Moves the way in to the rim cell farthest from the finish along the
    // corridors, so the route, and the race, run through most of the
    // labyrinth. Called once the passages are cut.
    startFarthest() {
        if (!this.rim) return;
        const endKey = this.positionToKey(...this.end);
        const steps = new Map([[endKey, 0]]);
        const queue = [endKey];
        for (let i = 0; i < queue.length; i++) {
            for (const next of Object.keys(this.getNeighbors(queue[i]))) {
                if (steps.has(next)) continue;
                steps.set(next, steps.get(queue[i]) + 1);
                queue.push(next);
            }
        }
        let farthest = this.start;
        for (const cell of this.rim) {
            if ((steps.get(this.positionToKey(...cell)) || 0) > (steps.get(this.positionToKey(...farthest)) || 0)) farthest = cell;
        }
        this.grid[this.start[0]][this.start[1]].start = false;
        this.start = farthest;
        this.grid[farthest[0]][farthest[1]].start = true;
    }

    // Ariadne's thread: one segment per step of the route, from the cell back
    // to the cell it was reached from
    layThread(path) {
        for (const [key, dir] of path) {
            this.delayedExec(() => {
                if (!STEP_OFFSET[dir]) return;
                const [row, col] = this.keyToPosition(key);
                const [x, y] = cellCentre(row, col);
                const [dx, dy] = STEP_OFFSET[dir];
                this.race.thread.push([x, y, x + dx * CELL, y + dy * CELL]);
            });
        }
    }

    // Each front glides after its newest cell, as a disc in the search's
    // colour. The depth-first front follows the newest cell all the time. The
    // other fronts are wide, and their newest cell jumps from branch to
    // branch, so those finish each trip before they pick the next cell.
    drawHeads(ctx, now) {
        const elapsed = this.lastFrame === null ? 0 : Math.min(100, now - this.lastFrame);
        this.lastFrame = now;
        const pull = 1 - Math.pow(0.62, elapsed / 16.7);
        const ring = DARK.has(this.algo) ? COLORS.cut : COLORS.ink;
        for (const head of this.heads) {
            if (!head.cell) continue;
            if (!head.at) {
                head.at = [...head.cell];
                head.target = head.cell;
            }
            const far = Math.hypot(head.target[0] - head.at[0], head.target[1] - head.at[1]);
            if (this.algo === 'dfs' || far < 0.3 * CELL) head.target = head.cell;
            head.at[0] += (head.target[0] - head.at[0]) * pull;
            head.at[1] += (head.target[1] - head.at[1]) * pull;
            drawDisc(ctx, head.at[0], head.at[1], FRONT_RADIUS, COLORS[this.algo], ring);
        }
    }

    // Randomized Prim's algorithm over the cells inside the outline
    generate() {
        let first = null;
        let count = 0;
        for (let i = 0; i < this.size; i++) {
            for (let j = 0; j < this.size; j++) {
                if (!this.isInside(i, j)) continue;
                count++;
                if (!first) first = [i, j];
            }
        }
        if (!first) return;

        const tree = new Set();
        tree.add(this.positionToKey(...first));
        let edges = [];
        edges.push(...this.getEdges(...first));

        while (tree.size < count && edges.length) {
            const chosenIndex = getRandomIndex(edges);
            const chosenEdge = edges[chosenIndex];
            edges.splice(chosenIndex, 1);
            const [src, dir, dest] = chosenEdge;
            tree.add(dest);

            const srcPosition = this.keyToPosition(src);
            const srcNode = this.grid[srcPosition[0]][srcPosition[1]];
            srcNode[dir] = true;

            const destPosition = this.keyToPosition(dest);
            const destNode = this.grid[destPosition[0]][destPosition[1]];
            destNode[OPPOSITE_DIRECTION[dir]] = true;

            edges.push(...this.getEdges(...destPosition));

            edges = edges.filter((edge) => {
                const [edgeSrc, edgeDir, edgeDest] = edge;
                return !tree.has(edgeDest);
            });
        }
    }

    // The walls of a cell that could be knocked down: those to a neighbour
    // inside the maze
    getEdges(row, col) {
        const edges = [];
        if (this.isInside(row - 1, col)) {
            edges.push([this.positionToKey(row, col), 'up', this.positionToKey(row - 1, col)]);
        }
        if (this.isInside(row + 1, col)) {
            edges.push([this.positionToKey(row, col), 'down', this.positionToKey(row + 1, col)]);
        }
        if (this.isInside(row, col + 1)) {
            edges.push([this.positionToKey(row, col), 'right', this.positionToKey(row, col + 1)]);
        }
        if (this.isInside(row, col - 1)) {
            edges.push([this.positionToKey(row, col), 'left', this.positionToKey(row, col - 1)]);
        }
        return edges;
    }

    getNeighbors(currKey) {
        const [row, col] = this.keyToPosition(currKey);
        const activeNeighbors = {};
        const currNode = this.grid[row][col];

        if (currNode.up === true) {
            activeNeighbors[this.positionToKey(row - 1, col)] = 'down';
        }
        if (currNode.down === true) {
            activeNeighbors[this.positionToKey(row + 1, col)] = 'up';
        }
        if (currNode.left === true) {
            activeNeighbors[this.positionToKey(row, col - 1)] = 'right';
        }
        if (currNode.right === true) {
            activeNeighbors[this.positionToKey(row, col + 1)] = 'left';
        }

        return activeNeighbors;
    }

    positionToKey(row, col) {
        return row + ',' + col;
    }

    keyToPosition(key) {
        return key.split(',').map(Number);
    }

    depthFirstSearch(currKey = this.start.join(','), targetKey = this.end.join(','), dir = null, visited = {}) {
        if (currKey in visited) {
            return [];
        }

        visited[currKey] = dir;
        this.nodesExplored++;

        this.delayedExec(() => {
            const [row, col] = this.keyToPosition(currKey);
            this.exploreStep(row, col);
        });

        if (currKey === targetKey) {
            return [[currKey, dir]];
        }

        const neighbors = this.getNeighbors(currKey);
        for (let neighborKey in neighbors) {
            const result = this.depthFirstSearch(neighborKey, targetKey, neighbors[neighborKey], visited);
            if (result.length > 0) {
                return [[currKey, dir], ...result];
            }
        }

        return [];
    }

    breadthFirstSearch(startKey = this.start.join(','), targetKey = this.end.join(','), visited = {}) {
        let queue = [[startKey, null]];
        let parents = { [startKey]: null };
        visited[startKey] = null;

        while (queue.length > 0) {
            const currKeyAndDir = queue.shift();
            const currKey = currKeyAndDir[0];
            const dir = currKeyAndDir[1];
            this.nodesExplored++;

            this.delayedExec(() => {
                const [row, col] = this.keyToPosition(currKey);
                this.exploreStep(row, col);
            });

            if (currKey === targetKey) {
                let path = [];
                let node = currKey;
                while (node !== null) {
                    if (node !== this.start.join(',')) {
                        path.unshift([node, visited[node]]);
                    }
                    node = parents[node];
                }
                return path;
            }

            const neighbors = this.getNeighbors(currKey);
            for (let neighbor in neighbors) {
                if (!(neighbor in visited)) {
                    queue.push([neighbor, neighbors[neighbor]]);
                    parents[neighbor] = currKey;
                    visited[neighbor] = neighbors[neighbor];
                }
            }
        }

        // The queue ran dry without reaching the target: no path.
        return [];
    }

    bidirectionalSearch(startKey = this.start.join(','), targetKey = this.end.join(',')) {
        const startVisited = {};
        const startQueue = [[startKey, null]];
        startVisited[startKey] = null;

        const endVisited = {};
        const endQueue = [[targetKey, null]];
        endVisited[targetKey] = null;

        let currQueue = startQueue;
        let currVisited = startVisited;

        let startParents = { [startKey]: null };
        let endParents = { [targetKey]: null };
        let currParents = startParents;

        while (currQueue.length > 0) {
            const currKeyAndDir = currQueue.shift();
            const currKey = currKeyAndDir[0];
            const dir = currKeyAndDir[1];
            this.nodesExplored++;

            this.delayedExec(() => {
                const [row, col] = this.keyToPosition(currKey);
                this.exploreStep(row, col);
            });

            const neighbors = this.getNeighbors(currKey);
            for (let neighbor in neighbors) {
                if (!(neighbor in currVisited)) {
                    currQueue.push([neighbor, neighbors[neighbor]]);
                    currParents[neighbor] = currKey;
                    currVisited[neighbor] = neighbors[neighbor];
                }
            }

            if (currKey in startVisited && currKey in endVisited) {
                this.meetKey = currKey;
                let startPath = [];
                let endPath = [];
                let startNode = currKey;
                let endNode = currKey;

                while (startNode !== null) {
                    if (startNode !== this.start.join(',')) {
                        startPath.unshift([startNode, startVisited[startNode]]);
                    }
                    startNode = startParents[startNode];
                }

                while (endNode !== null) {
                    if (endNode !== this.end.join(',')) {
                        endPath.unshift([endNode, endVisited[endNode]]);
                    }
                    endNode = endParents[endNode];
                }

                return startPath.concat(endPath);
            }
            currVisited = currVisited === startVisited ? endVisited : startVisited;
            currQueue = currQueue === startQueue ? endQueue : startQueue;
            currParents = currParents === startParents ? endParents : startParents;
        }

        // Both queues ran dry without the two searches meeting: no path.
        return [];
    }
}

class Node {
    constructor() {
        this.up = false;
        this.down = false;
        this.left = false;
        this.right = false;
        this.start = false;
        this.end = false;
        this.inside = true; // inside the maze's outline; a round maze leaves its corners out
    }
}

const getRandomIndex = (arr) => {
    return Math.floor(Math.random() * arr.length);
};


function setText(id, text) {
    document.getElementById(id).textContent = text;
}

// A search's place on the board before it starts, and once it is done
function resetStats(prefix) {
    setText('explored-' + prefix, '0');
    setText('time-' + prefix, 'searching…');
    document.getElementById('stats-' + prefix).classList.remove('solved');
    document.querySelector('.card[data-algo="' + prefix + '"]').classList.remove('winner');
}

function updateStats(maze, solveTime, prefix) {
    setText('explored-' + prefix, maze.nodesExplored);
    setText('time-' + prefix, solveTime.toFixed(2) + 'ms');
    document.getElementById('stats-' + prefix).classList.add('solved');
}

// Timing. One timed run is not enough: a search takes about a millisecond
// or less, and some browsers round performance.now() to a whole one. So
// each search is timed with drawing switched off, in TIMING_BATCHES batches.
// A batch repeats the search until at least BATCH_MS have passed and divides
// by the number of runs; the time reported is the median batch.
const TIMING_BATCHES = 5;
const BATCH_MS = 4;

function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    if (sorted.length % 2 === 1) return sorted[middle];
    return (sorted[middle - 1] + sorted[middle]) / 2;
}

function timeSearch(maze, searchName) {
    // A copy of the maze whose drawing queue throws every step away
    const quiet = Maze.clone(maze, null, () => {});
    const perRun = [];
    for (let batch = 0; batch < TIMING_BATCHES; batch++) {
        const t0 = performance.now();
        let runs = 0;
        let elapsed = 0;
        while (elapsed < BATCH_MS) {
            quiet[searchName]();
            runs++;
            elapsed = performance.now() - t0;
        }
        perRun.push(elapsed / runs);
    }
    return median(perRun);
}

// The searches with the lowest time as the cards show it, to two decimal
// places. Two cards that read the same are a tie, so both are listed.
function fastest(times) {
    let best = Infinity;
    for (const time of Object.values(times)) {
        best = Math.min(best, Number(time.toFixed(2)));
    }
    return Object.keys(times).filter((prefix) => Number(times[prefix].toFixed(2)) === best);
}

function highlightWinner(times) {
    const winners = fastest(times);
    for (const prefix of winners) {
        const card = document.querySelector('.card[data-algo="' + prefix + '"]');
        card.classList.add('winner');
    }
    const time = times[winners[0]].toFixed(2) + 'ms';
    if (winners.length === 1) {
        const name = document.querySelector('.card[data-algo="' + winners[0] + '"] h2').textContent;
        resultValue.textContent = name + ' in ' + time;
    } else {
        // A tie names the searches by their short tags (DFS, BFS, BDS) to keep the line short
        const tags = winners.map((prefix) => document.querySelector('.card[data-algo="' + prefix + '"] .card-tag').textContent);
        resultValue.textContent = tags.slice(0, -1).join(', ') + ' and ' + tags.at(-1) + ', tied at ' + time;
    }
}


// The overlay is redrawn every frame while anything on it moves, until all
// three searches are drawn. Then one last frame, and the loop stops.
let race = null;
let runners = [];
let overlayFrame = 0;
let overlayStopAt = Infinity;

// now is the frame's time; Infinity draws the final state, with nothing moving
function drawOverlay(now) {
    if (!race) return;
    overlay.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    drawThread(overlay, race.thread);
    drawDisc(overlay, ...cellCentre(...race.start), START_RADIUS, COLORS.thread, COLORS.ink);
    drawFinish(overlay, ...cellCentre(...race.end));
    if (!Number.isFinite(now)) return;
    for (const maze of runners) {
        if (!maze.settled) maze.drawHeads(overlay, now);
    }
}

function stopOverlay() {
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(overlayFrame);
    overlayStopAt = Infinity;
}

function animateOverlay() {
    if (typeof requestAnimationFrame !== 'function') return;
    const frame = (now) => {
        drawOverlay(now);
        if (now >= overlayStopAt) return;
        overlayFrame = requestAnimationFrame(frame);
    };
    overlayFrame = requestAnimationFrame(frame);
}

function runMaze() {
    // Stop the last maze's drawing, whether or not it has drawn anything yet
    for (const queue of queues) queue.cancel();
    stopOverlay();

    // The button reads "Solving…" and the result line empties until all three finish drawing
    refresh.classList.add('busy');
    resultValue.textContent = '';

    queues = ALGOS.map(() => makeDelayedExec(speed));
    const first = new Maze(MAZE_SIZE, ctx, queues[0], { round: true });
    first.generate();
    first.startFarthest();
    const mazes = [first, Maze.clone(first, ctx, queues[1]), Maze.clone(first, ctx, queues[2])];
    race = { owner: new Map(), thread: [], start: first.start, end: first.end };
    ALGOS.forEach((algo, i) => mazes[i].show(algo, race));
    runners = mazes;
    first.paint();

    // Each search runs once to fill its drawing queue and count what it
    // explored, then is timed separately with drawing switched off.
    const paths = {
        dfs: mazes[0].depthFirstSearch(),
        bfs: mazes[1].breadthFirstSearch(),
        bds: mazes[2].bidirectionalSearch(),
    };
    const times = {
        dfs: timeSearch(mazes[0], 'depthFirstSearch'),
        bfs: timeSearch(mazes[1], 'breadthFirstSearch'),
        bds: timeSearch(mazes[2], 'bidirectionalSearch'),
    };

    // The board counts each search's steps as they are drawn; when a search
    // is done its front leaves and its numbers are filled in
    for (const maze of mazes) {
        const algo = maze.algo;
        resetStats(algo);
        maze.onStep = (count) => setText('explored-' + algo, count);
        maze.delayedExec(() => {
            maze.settle();
            updateStats(maze, times[algo], algo);
        });
    }

    // Every search takes one step per tick, so the one with the fewest steps
    // reaches the Minotaur first, and lays Ariadne's thread back to the way in
    const leader = mazes.reduce((best, maze) => (maze.nodesExplored < best.nodesExplored ? maze : best));
    leader.layThread(paths[leader.algo]);

    // With reduced motion the race appears in its final state at once
    if (prefersReducedMotion()) {
        while (queues.map((queue) => queue.step()).some(Boolean));
        drawOverlay(Infinity);
    } else {
        animateOverlay();
    }

    // Name the winner after all three drawing queues drain
    let drained = 0;
    const onAllDrained = () => {
        drained++;
        if (drained === ALGOS.length) {
            highlightWinner(times);
            refresh.classList.remove('busy');
            overlayStopAt = performance.now();
        }
    };
    for (const queue of queues) queue.onDrain(onAllDrained);
}

// Initial run
runMaze();

// Controls
refresh.onclick = runMaze;

slider.oninput = function () {
    speed = this.value;
    speedDisplay.textContent = this.value + 'ms';
};
