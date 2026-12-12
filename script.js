const canvasDFS = document.getElementById('canvas-dfs');
const canvasBFS = document.getElementById('canvas-bfs');
const canvasBDS = document.getElementById('canvas-bds');
const refresh = document.getElementById('refresh');
const slider = document.getElementById('myRange');
const speedDisplay = document.getElementById('speed-display');
const resultValue = document.getElementById('result-value');

let ctxDFS = canvasDFS.getContext('2d');
let ctxBFS = canvasBFS.getContext('2d');
let ctxBDS = canvasBDS.getContext('2d');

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

    // Draws every queued step at once, for reduced motion
    delayedPrint.flush = () => {
        while (queue.length) {
            const fn = queue.shift();
            fn();
        }
    };

    delayedPrint.cancel = () => {
        clearInterval(intervalId);
        queue.length = 0;
        onDrain = null;
    };

    return delayedPrint;
};

let speed = 0;

// Each maze's three drawing queues, made by runMaze
let delayedExecDfs = null;
let delayedExecBfs = null;
let delayedExecBds = null;

const POSITION_SIZE = 7;

// The mazes use the palette in style.css (the --maze-* custom properties), so the
// page and the canvases share one set of colours. The fallbacks match style.css
// and are used where there is no stylesheet to read, as in the tests.
const cssColor = (name, fallback) => {
    if (typeof getComputedStyle !== 'function') return fallback;
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
};
const COLORS = {
    wall: cssColor('--maze-wall', '#4b4b6e'),
    corridor: cssColor('--maze-corridor', '#000000'),
    explored: {
        dfs: cssColor('--maze-explored-dfs', '#00a6d6'),
        bfs: cssColor('--maze-explored-bfs', '#9b3dff'),
        bds: cssColor('--maze-explored-bds', '#22b14c'),
    },
    route: cssColor('--maze-route', '#ffe11a'),
    marker: cssColor('--maze-marker', '#ffffff'),
    markerEdge: cssColor('--maze-marker-edge', '#000000'),
};
// Every block gets a 1px light top-left edge and a dark bottom-right edge,
// drawn over its own colour, so one pair of tints bevels every colour.
const BEVEL = {
    light: 'rgba(255, 255, 255, 0.45)',
    dark: 'rgba(0, 0, 0, 0.4)',
};
// The marker sprites, one character per pixel: start is a play button and
// finish is a star. Each pixel is SPRITE_PIXEL canvas pixels wide.
const SPRITES = {
    start: [
        'X......',
        'XXX....',
        'XXXXX..',
        'XXXXXXX',
        'XXXXX..',
        'XXX....',
        'X......',
    ],
    finish: [
        '....X....',
        '...XXX...',
        'XXXXXXXXX',
        '.XXXXXXX.',
        '..XXXXX..',
        '.XXX.XXX.',
        '.XX...XX.',
    ],
};
const SPRITE_PIXEL = 2;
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

class Maze {
    constructor(size, ctx, delayedExec) {
        this.delayedExec = delayedExec;
        this.ctx = ctx;
        this.grid = this.initializeGrid(size);
        this.start = [getRandomIndex(this.grid[0]), getRandomIndex(this.grid[0])];
        this.end = [getRandomIndex(this.grid[0]), getRandomIndex(this.grid[0])];
        // The end is never the start cell, except on a 1x1 grid, which has no other
        while (size > 1 && this.end[0] === this.start[0] && this.end[1] === this.start[1]) {
            this.end = [getRandomIndex(this.grid[0]), getRandomIndex(this.grid[0])];
        }
        this.size = size;
        this.nodesExplored = 0;
        this.exploredColor = COLORS.explored.dfs;

        this.grid[this.start[0]][this.start[1]].start = true;
        this.grid[this.end[0]][this.end[1]].end = true;
    }

    static clone(maze, ctx, delayedExec) {
        const clonedMaze = new Maze(maze.size, ctx);
        clonedMaze.grid = maze.grid;
        clonedMaze.start = maze.start;
        clonedMaze.end = maze.end;
        clonedMaze.delayedExec = delayedExec;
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

    paint() {
        // Walls: the whole board in the wall colour, bevelled into blocks one
        // corridor-width wide. The corridors are then drawn over it, flat.
        const extent = this.grid.length * 2 * POSITION_SIZE;
        this.ctx.fillStyle = COLORS.wall;
        this.ctx.fillRect(0, 0, extent, extent);
        for (let i = 0; i < extent; i += POSITION_SIZE) {
            this.ctx.fillStyle = BEVEL.light;
            this.ctx.fillRect(0, i, extent, 1);
            this.ctx.fillRect(i, 0, 1, extent);
            this.ctx.fillStyle = BEVEL.dark;
            this.ctx.fillRect(0, i + POSITION_SIZE - 1, extent, 1);
            this.ctx.fillRect(i + POSITION_SIZE - 1, 0, 1, extent);
        }

        for (let i = 0; i < this.grid.length; i++) {
            for (let j = 0; j < this.grid[0].length; j++) {
                let currNode = this.grid[i][j];
                let x = POSITION_SIZE * j * 2;
                let y = POSITION_SIZE * i * 2;

                this.ctx.fillStyle = COLORS.corridor;
                this.ctx.fillRect(x, y, POSITION_SIZE, POSITION_SIZE);

                if (currNode.up === true) {
                    this.ctx.fillRect(x, y - POSITION_SIZE, POSITION_SIZE, POSITION_SIZE);
                }
                if (currNode.down === true) {
                    this.ctx.fillRect(x, y + POSITION_SIZE, POSITION_SIZE, POSITION_SIZE);
                }
                if (currNode.left === true) {
                    this.ctx.fillRect(x - POSITION_SIZE, y, POSITION_SIZE, POSITION_SIZE);
                }
                if (currNode.right === true) {
                    this.ctx.fillRect(x + POSITION_SIZE, y, POSITION_SIZE, POSITION_SIZE);
                }
            }
        }

        this.drawMarkers();
    }

    // Start and finish are white pixel sprites with a black edge, so they read
    // over any colour. They are larger than a cell, so they are drawn again
    // after every step that could paint over them.
    drawMarkers() {
        this.drawSprite(SPRITES.start, this.start);
        this.drawSprite(SPRITES.finish, this.end);
    }

    drawSprite(sprite, [row, col]) {
        const p = SPRITE_PIXEL;
        const left = Math.round(POSITION_SIZE * col * 2 + POSITION_SIZE / 2 - (sprite[0].length * p) / 2);
        const top = Math.round(POSITION_SIZE * row * 2 + POSITION_SIZE / 2 - (sprite.length * p) / 2);
        // The edge first: every pixel grown by 1 on each side, then the pixels
        for (const [color, grow] of [[COLORS.markerEdge, 1], [COLORS.marker, 0]]) {
            this.ctx.fillStyle = color;
            sprite.forEach((line, r) => {
                for (let c = 0; c < line.length; c++) {
                    if (line[c] === 'X') {
                        this.ctx.fillRect(left + c * p - grow, top + r * p - grow, p + grow * 2, p + grow * 2);
                    }
                }
            });
        }
    }

    // One block: the colour, then a light top-left edge and a dark bottom-right one
    fillBlock(x, y, color) {
        const s = POSITION_SIZE;
        this.ctx.fillStyle = color;
        this.ctx.fillRect(x, y, s, s);
        this.ctx.fillStyle = BEVEL.light;
        this.ctx.fillRect(x, y, s, 1);
        this.ctx.fillRect(x, y + 1, 1, s - 1);
        this.ctx.fillStyle = BEVEL.dark;
        this.ctx.fillRect(x + 1, y + s - 1, s - 1, 1);
        this.ctx.fillRect(x + s - 1, y + 1, 1, s - 2);
    }

    // One step of a search or of the route: the cell (unless a marker sits on
    // it) and the opening it was reached through, then the markers on top.
    paintStep(row, col, dir, color) {
        const x = POSITION_SIZE * col * 2;
        const y = POSITION_SIZE * row * 2;
        if (this.grid[row][col].start === false && this.grid[row][col].end === false) {
            this.fillBlock(x, y, color);
        }
        if (STEP_OFFSET[dir]) {
            const [dx, dy] = STEP_OFFSET[dir];
            this.fillBlock(x + dx * POSITION_SIZE, y + dy * POSITION_SIZE, color);
        }
        this.drawMarkers();
    }

    paintCorrectPath(keys, color) {
        for (let key of keys) {
            const [currKey, dir] = key;
            this.delayedExec(() => {
                const [row, col] = this.keyToPosition(currKey);
                this.paintStep(row, col, dir, color);
            });
        }
    }

    generate() {
        const tree = new Set();
        tree.add('0,0');
        let edges = [];
        edges.push(...this.getEdges(0, 0));

        while (tree.size < this.grid.length ** 2) {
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

    getEdges(row, col) {
        const edges = [];
        if (row - 1 >= 0) {
            edges.push([this.positionToKey(row, col), 'up', this.positionToKey(row - 1, col)]);
        }
        if (row + 1 < this.grid.length) {
            edges.push([this.positionToKey(row, col), 'down', this.positionToKey(row + 1, col)]);
        }
        if (col + 1 < this.grid[0].length) {
            edges.push([this.positionToKey(row, col), 'right', this.positionToKey(row, col + 1)]);
        }
        if (col - 1 >= 0) {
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
            this.paintStep(row, col, dir, this.exploredColor);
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
                this.paintStep(row, col, dir, this.exploredColor);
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
                this.paintStep(row, col, dir, this.exploredColor);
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
    }
}

const getRandomIndex = (arr) => {
    return Math.floor(Math.random() * arr.length);
};

function updateStats(maze, path, solveTime, prefix) {
    document.getElementById('explored-' + prefix).textContent = maze.nodesExplored;
    // Count steps, not entries: depth-first search lists the start cell (with no
    // direction) and the other two searches do not. Every search returns an
    // array, empty when there is no route.
    const steps = path.filter(([, dir]) => dir).length;
    document.getElementById('path-' + prefix).textContent = steps;
    document.getElementById('time-' + prefix).textContent = solveTime.toFixed(2) + 'ms';
    document.getElementById('stats-' + prefix).classList.add('solved');
    // Remove any previous winner highlight
    document.querySelector('.card[data-algo="' + prefix + '"]').classList.remove('winner');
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
        document.querySelector('.card[data-algo="' + prefix + '"]').classList.add('winner');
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

function runMaze() {
    // Stop the last maze's drawing, whether or not it has drawn anything yet
    for (const delayedExec of [delayedExecDfs, delayedExecBfs, delayedExecBds]) {
        if (delayedExec) delayedExec.cancel();
    }

    ctxDFS.clearRect(0, 0, canvasDFS.width, canvasDFS.height);
    ctxBFS.clearRect(0, 0, canvasBFS.width, canvasBFS.height);
    ctxBDS.clearRect(0, 0, canvasBDS.width, canvasBDS.height);

    document.getElementById('stats-dfs').classList.remove('solved');
    document.getElementById('stats-bfs').classList.remove('solved');
    document.getElementById('stats-bds').classList.remove('solved');

    // The button reads "Solving…" and the result line empties until all three finish drawing
    refresh.classList.add('busy');
    resultValue.textContent = '';

    delayedExecDfs = makeDelayedExec(speed);
    delayedExecBfs = makeDelayedExec(speed);
    delayedExecBds = makeDelayedExec(speed);

    let mazeDFS = new Maze(40, ctxDFS, delayedExecDfs);
    mazeDFS.generate();
    let mazeBFS = Maze.clone(mazeDFS, ctxBFS, delayedExecBfs);
    let mazeBDS = Maze.clone(mazeDFS, ctxBDS, delayedExecBds);

    mazeDFS.exploredColor = COLORS.explored.dfs;
    mazeBFS.exploredColor = COLORS.explored.bfs;
    mazeBDS.exploredColor = COLORS.explored.bds;

    mazeDFS.paint();
    mazeBFS.paint();
    mazeBDS.paint();

    // Each search runs once to fill its drawing queue and count what it
    // explored, then is timed separately with drawing switched off.
    let dfsPath = mazeDFS.depthFirstSearch();
    let bfsPath = mazeBFS.breadthFirstSearch();
    let bdsPath = mazeBDS.bidirectionalSearch();

    const dfsTime = timeSearch(mazeDFS, 'depthFirstSearch');
    const bfsTime = timeSearch(mazeBFS, 'breadthFirstSearch');
    const bdsTime = timeSearch(mazeBDS, 'bidirectionalSearch');

    updateStats(mazeDFS, dfsPath, dfsTime, 'dfs');
    updateStats(mazeBFS, bfsPath, bfsTime, 'bfs');
    updateStats(mazeBDS, bdsPath, bdsTime, 'bds');

    mazeDFS.paintCorrectPath(dfsPath, COLORS.route);
    mazeBFS.paintCorrectPath(bfsPath, COLORS.route);
    mazeBDS.paintCorrectPath(bdsPath, COLORS.route);

    // With reduced motion each maze appears in its final state at once
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) {
        delayedExecDfs.flush();
        delayedExecBfs.flush();
        delayedExecBds.flush();
    }

    // Highlight winner after all animation queues drain
    let drained = 0;
    const onAllDrained = () => {
        drained++;
        if (drained === 3) {
            highlightWinner({ dfs: dfsTime, bfs: bfsTime, bds: bdsTime });
            refresh.classList.remove('busy');
        }
    };
    delayedExecDfs.onDrain(onAllDrained);
    delayedExecBfs.onDrain(onAllDrained);
    delayedExecBds.onDrain(onAllDrained);
}

// Initial run
runMaze();

// Controls
refresh.onclick = runMaze;

slider.oninput = function () {
    speed = this.value;
    speedDisplay.textContent = this.value + 'ms';
};
