'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { loadScript } = require('./load-script.js');

const page = loadScript();
const { Maze, makeDelayedExec } = page;

const noop = () => {};
const STEP = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] };
const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };

// Values built inside the vm sandbox have that sandbox's Array prototype, so
// deepStrictEqual needs them copied into plain arrays first.
const plain = (value) => JSON.parse(JSON.stringify(value));
const keysOf = (path) => Array.from(path, ([key]) => key);
const toPosition = (key) => key.split(',').map(Number);

// Builds a maze with a fixed start, end and set of open passages.
// Each passage is [cellKey, direction] and is opened in both directions.
function buildMaze(size, { start, end, passages }) {
    const maze = new Maze(size, null, noop);
    // The constructor picks a random start and end. Replace them.
    for (const row of maze.grid) {
        for (const node of row) {
            node.start = false;
            node.end = false;
        }
    }
    maze.start = start;
    maze.end = end;
    maze.grid[start[0]][start[1]].start = true;
    maze.grid[end[0]][end[1]].end = true;

    for (const [key, dir] of passages) {
        const [row, col] = toPosition(key);
        maze.grid[row][col][dir] = true;
        maze.grid[row + STEP[dir][0]][col + STEP[dir][1]][OPPOSITE[dir]] = true;
    }
    return maze;
}

function generateMaze(size) {
    const maze = new Maze(size, null, noop);
    maze.generate();
    return maze;
}

// Reference search written against the raw node flags, independent of the
// code under test. Returns the cell keys from `from` to `to`, or null.
function referenceRoute(maze, from, to) {
    const parents = new Map([[from, null]]);
    const queue = [from];
    while (queue.length > 0) {
        const key = queue.shift();
        const [row, col] = toPosition(key);
        for (const dir of Object.keys(STEP)) {
            if (maze.grid[row][col][dir] !== true) continue;
            const next = (row + STEP[dir][0]) + ',' + (col + STEP[dir][1]);
            if (!parents.has(next)) {
                parents.set(next, key);
                queue.push(next);
            }
        }
    }
    if (to === undefined) return [...parents.keys()];
    if (!parents.has(to)) return null;
    const route = [];
    for (let key = to; key !== null; key = parents.get(key)) route.unshift(key);
    return route;
}

function countOpenFlags(maze) {
    let count = 0;
    for (const row of maze.grid) {
        for (const node of row) {
            for (const dir of Object.keys(STEP)) {
                if (node[dir] === true) count++;
            }
        }
    }
    return count;
}

// Every path entry is [cellKey, direction]. The direction is the side of the
// cell the search came in through, so that side must be an open passage.
function assertStepsAreOpenPassages(maze, path) {
    for (const [key, dir] of path) {
        if (dir === null) continue;
        const [row, col] = toPosition(key);
        assert.equal(maze.grid[row][col][dir], true, `${key} has no passage ${dir}`);
    }
}

// A 3x3 maze with one route from S to E and a dead end below S:
//
//   S - o - o
//   |       |
//   o   o - o
//   |   |
//   o   o - E
const DEAD_END_ROUTE = ['0,0', '0,1', '0,2', '1,2', '1,1', '2,1', '2,2'];
const deadEndMaze = () => buildMaze(3, {
    start: [0, 0],
    end: [2, 2],
    passages: [
        ['0,0', 'right'], ['0,1', 'right'], ['0,2', 'down'], ['1,2', 'left'],
        ['1,1', 'down'], ['2,1', 'right'], ['0,0', 'down'], ['1,0', 'down'],
    ],
});

// A ring around the outside of a 3x3 grid, so every cell on it can be reached
// two ways round from S. The end cell is chosen per test:
//
//   S - o - o
//   |       |
//   o       o
//   |       |
//   o - o - o
const ringMaze = (end) => buildMaze(3, {
    start: [0, 0],
    end,
    passages: [
        ['0,0', 'right'], ['0,1', 'right'], ['0,2', 'down'], ['1,2', 'down'],
        ['2,2', 'left'], ['2,1', 'left'], ['2,0', 'up'], ['1,0', 'up'],
    ],
});

// E has no open passage at all:
//
//   S - o
//
//   o   E
const walledOffMaze = () => buildMaze(2, {
    start: [0, 0],
    end: [1, 1],
    passages: [['0,0', 'right']],
});

const sameCellMaze = () => buildMaze(2, {
    start: [0, 0],
    end: [0, 0],
    passages: [['0,0', 'right']],
});

describe('maze generation', () => {
    test('connects every cell to every other cell', () => {
        for (const size of [2, 5, 12]) {
            const maze = generateMaze(size);
            assert.equal(referenceRoute(maze, '0,0').length, size * size);
        }
    });

    test('opens exactly size*size - 1 passages, so there are no loops', () => {
        for (const size of [2, 5, 12]) {
            const maze = generateMaze(size);
            // Each passage sets one flag on each of its two cells.
            assert.equal(countOpenFlags(maze), 2 * (size * size - 1));
        }
    });

    test('opens every passage from both sides and never off the grid', () => {
        const size = 12;
        const maze = generateMaze(size);
        for (let row = 0; row < size; row++) {
            for (let col = 0; col < size; col++) {
                for (const dir of Object.keys(STEP)) {
                    if (maze.grid[row][col][dir] !== true) continue;
                    const nextRow = row + STEP[dir][0];
                    const nextCol = col + STEP[dir][1];
                    assert.ok(nextRow >= 0 && nextRow < size, `${row},${col} opens ${dir} off the grid`);
                    assert.ok(nextCol >= 0 && nextCol < size, `${row},${col} opens ${dir} off the grid`);
                    assert.equal(maze.grid[nextRow][nextCol][OPPOSITE[dir]], true);
                }
            }
        }
    });

    test('never puts the start and the end on the same cell', () => {
        // On a 2x2 grid a random end lands on the start one time in four, so
        // 200 mazes would all but certainly catch it.
        for (let run = 0; run < 200; run++) {
            const maze = new Maze(2, null, noop);
            assert.notDeepEqual(plain(maze.end), plain(maze.start));
        }
    });

    test('finishes on a 1x1 grid without opening anything', () => {
        const maze = generateMaze(1);
        assert.equal(countOpenFlags(maze), 0);
        assert.deepEqual(plain(maze.start), [0, 0]);
        assert.deepEqual(plain(maze.end), [0, 0]);
    });
});

describe('round maze', () => {
    const roundMaze = (size) => {
        const maze = new Maze(size, null, noop, { round: true });
        maze.generate();
        return maze;
    };
    const insideKeys = (maze) => {
        const keys = [];
        maze.grid.forEach((row, i) => row.forEach((node, j) => { if (node.inside) keys.push(i + ',' + j); }));
        return keys;
    };

    test('is a circle cut from the grid, with the corners left out', () => {
        const maze = roundMaze(27);
        const inside = insideKeys(maze);
        assert.ok(inside.length > 500 && inside.length < 27 * 27);
        for (const [row, col] of [[0, 0], [0, 26], [26, 0], [26, 26]]) {
            assert.equal(maze.grid[row][col].inside, false, `${row},${col} is inside`);
        }
        assert.equal(maze.grid[13][13].inside, true);
    });

    test('connects every cell inside, with no loops, and opens nothing outside', () => {
        for (const size of [9, 27]) {
            const maze = roundMaze(size);
            const inside = insideKeys(maze);
            const reached = referenceRoute(maze, maze.start.join(','));
            assert.deepEqual(new Set(reached), new Set(inside));
            assert.equal(countOpenFlags(maze), 2 * (inside.length - 1));
            for (const row of maze.grid) {
                for (const node of row) {
                    if (node.inside) continue;
                    for (const dir of Object.keys(STEP)) assert.notEqual(node[dir], true);
                }
            }
        }
    });

    test('finishes at the centre and starts on the rim', () => {
        for (let run = 0; run < 30; run++) {
            const maze = new Maze(27, null, noop, { round: true });
            assert.deepEqual(plain(maze.end), [13, 13]);
            const [row, col] = maze.start;
            assert.equal(maze.grid[row][col].inside, true);
            const onRim = Object.values(STEP).some(([dr, dc]) => {
                const next = maze.grid[row + dr] && maze.grid[row + dr][col + dc];
                return !next || !next.inside;
            });
            assert.ok(onRim, `${row},${col} is not on the rim`);
        }
    });

    test('startFarthest moves the way in to the rim cell farthest from the centre', () => {
        for (let run = 0; run < 10; run++) {
            const maze = new Maze(15, null, noop, { round: true });
            maze.generate();
            maze.startFarthest();
            const endKey = maze.end.join(',');
            const routeFrom = (cell) => referenceRoute(maze, cell.join(','), endKey).length;
            assert.ok(maze.rim.some(([row, col]) => row === maze.start[0] && col === maze.start[1]));
            assert.equal(maze.grid[maze.start[0]][maze.start[1]].start, true);
            for (const cell of maze.rim) assert.ok(routeFrom(cell) <= routeFrom(maze.start));
        }
    });

    test('a cell keeps the colour of the first search to reach it', () => {
        const ctx = page.element('test-canvas').getContext('2d');
        const now = (step) => step();
        for (let run = 0; run < 5; run++) {
            const dfsMaze = new Maze(15, ctx, now, { round: true });
            dfsMaze.generate();
            const bfsMaze = Maze.clone(dfsMaze, ctx, now);
            const race = { owner: new Map(), thread: [] };
            dfsMaze.show('dfs', race);
            bfsMaze.show('bfs', race);
            // Depth-first runs to the end first, so it keeps every cell it reached;
            // breadth-first only takes the cells depth-first never reached
            dfsMaze.depthFirstSearch();
            bfsMaze.breadthFirstSearch();
            const owners = [...race.owner.values()];
            assert.equal(owners.filter((algo) => algo === 'dfs').length, dfsMaze.nodesExplored);
            assert.equal(dfsMaze.drawn, dfsMaze.nodesExplored);
            assert.equal(bfsMaze.drawn, bfsMaze.nodesExplored);
            for (const key of race.owner.keys()) {
                const [row, col] = toPosition(key);
                assert.ok(dfsMaze.isInside(row, col), `${key} is outside`);
            }
        }
    });

    test('all three searches find the single route, and a clone stays round', () => {
        for (let run = 0; run < 10; run++) {
            const dfsMaze = roundMaze(15);
            const bfsMaze = Maze.clone(dfsMaze, null, noop);
            const bdsMaze = Maze.clone(dfsMaze, null, noop);
            assert.equal(bfsMaze.round, true);
            const route = referenceRoute(dfsMaze, dfsMaze.start.join(','), dfsMaze.end.join(','));

            assert.deepEqual(keysOf(dfsMaze.depthFirstSearch()), route);
            assert.deepEqual(keysOf(bfsMaze.breadthFirstSearch()), route.slice(1));
            assert.equal(bdsMaze.bidirectionalSearch().length, route.length - 1);
        }
    });
});

describe('grid helpers', () => {
    test('getEdges lists only the neighbours that are on the grid', () => {
        const maze = new Maze(3, null, noop);
        const targets = (row, col) => Array.from(maze.getEdges(row, col), ([, dir, dest]) => dir + ' ' + dest).sort();

        assert.deepEqual(targets(0, 0), ['down 1,0', 'right 0,1']);
        assert.deepEqual(targets(0, 1), ['down 1,1', 'left 0,0', 'right 0,2']);
        assert.deepEqual(targets(1, 1), ['down 2,1', 'left 1,0', 'right 1,2', 'up 0,1']);
        assert.deepEqual(targets(2, 2), ['left 2,1', 'up 1,2']);
    });

    test('getNeighbors returns only cells joined by an open passage', () => {
        const maze = deadEndMaze();
        // Each value is the side of the neighbour that leads back to the cell.
        assert.deepEqual(plain(maze.getNeighbors('0,0')), { '1,0': 'up', '0,1': 'left' });
        assert.deepEqual(plain(maze.getNeighbors('1,1')), { '2,1': 'up', '1,2': 'left' });
        assert.deepEqual(plain(maze.getNeighbors('2,0')), { '1,0': 'down' });
    });
});

describe('depth-first search', () => {
    test('returns the route from start to end and leaves the dead end out', () => {
        const maze = deadEndMaze();
        const path = maze.depthFirstSearch();

        assert.deepEqual(plain(path), [
            ['0,0', null], ['0,1', 'left'], ['0,2', 'left'], ['1,2', 'up'],
            ['1,1', 'right'], ['2,1', 'up'], ['2,2', 'left'],
        ]);
        // It tried the dead end first, so it visited all nine cells.
        assert.equal(maze.nodesExplored, 9);
    });

    test('returns an empty path when the end is walled off', () => {
        const maze = walledOffMaze();
        assert.deepEqual(plain(maze.depthFirstSearch()), []);
        assert.equal(maze.nodesExplored, 2);
    });

    test('returns just the start cell when start and end are the same', () => {
        assert.deepEqual(plain(sameCellMaze().depthFirstSearch()), [['0,0', null]]);
    });
});

describe('breadth-first search', () => {
    test('returns the route to the end, not counting the start cell', () => {
        const maze = deadEndMaze();
        const path = maze.breadthFirstSearch();

        assert.deepEqual(plain(path), [
            ['0,1', 'left'], ['0,2', 'left'], ['1,2', 'up'],
            ['1,1', 'right'], ['2,1', 'up'], ['2,2', 'left'],
        ]);
    });

    test('returns the shortest route when a longer one also exists', () => {
        // Two steps one way round the ring, six steps the other way.
        assert.deepEqual(keysOf(ringMaze([0, 2]).breadthFirstSearch()), ['0,1', '0,2']);
        assert.deepEqual(keysOf(ringMaze([2, 0]).breadthFirstSearch()), ['1,0', '2,0']);
        // Depth-first search goes down first, so it takes the long way to 0,2.
        assert.deepEqual(
            keysOf(ringMaze([0, 2]).depthFirstSearch()),
            ['0,0', '1,0', '2,0', '2,1', '2,2', '1,2', '0,2'],
        );
    });

    test('returns an empty path when the end is walled off, and when start is the end', () => {
        assert.deepEqual(plain(walledOffMaze().breadthFirstSearch()), []);
        assert.deepEqual(plain(sameCellMaze().breadthFirstSearch()), []);
    });
});

describe('bidirectional search', () => {
    test('joins a half from the start and a half from the end into the full route', () => {
        const maze = deadEndMaze();
        const path = maze.bidirectionalSearch();

        // One entry per step of the route. The cell where the two halves meet
        // is listed once by each half; the start and end cells are left out.
        assert.equal(path.length, DEAD_END_ROUTE.length - 1);
        assert.deepEqual(new Set([...keysOf(path), '0,0', '2,2']), new Set(DEAD_END_ROUTE));
        assertStepsAreOpenPassages(maze, path);
    });

    test('handles start and end being next to each other or the same cell', () => {
        const adjacent = buildMaze(2, { start: [0, 0], end: [0, 1], passages: [['0,0', 'right']] });
        assert.deepEqual(plain(adjacent.bidirectionalSearch()), [['0,1', 'left']]);
        assert.deepEqual(plain(sameCellMaze().bidirectionalSearch()), []);
    });

    test('returns an empty path when the end is walled off', () => {
        assert.deepEqual(plain(walledOffMaze().bidirectionalSearch()), []);
    });
});

describe('all three searches on generated mazes', () => {
    test('each one finds the single route between start and end', () => {
        for (let run = 0; run < 25; run++) {
            const dfsMaze = generateMaze(10);
            const bfsMaze = Maze.clone(dfsMaze, null, noop);
            const bdsMaze = Maze.clone(dfsMaze, null, noop);
            const startKey = dfsMaze.start.join(',');
            const endKey = dfsMaze.end.join(',');
            const route = referenceRoute(dfsMaze, startKey, endKey);

            const dfsPath = dfsMaze.depthFirstSearch();
            const bfsPath = bfsMaze.breadthFirstSearch();
            const bdsPath = bdsMaze.bidirectionalSearch();

            assert.deepEqual(keysOf(dfsPath), route);
            assert.deepEqual(keysOf(bfsPath), route.slice(1));
            assert.equal(bdsPath.length, route.length - 1);
            assert.deepEqual(new Set([...keysOf(bdsPath), startKey, endKey]), new Set(route));

            for (const [maze, path] of [[dfsMaze, dfsPath], [bfsMaze, bfsPath], [bdsMaze, bdsPath]]) {
                assertStepsAreOpenPassages(maze, path);
            }
        }
    });

    test('a cloned maze shares the grid, start and end but counts its own explored cells', () => {
        const original = generateMaze(8);
        const clone = Maze.clone(original, null, noop);

        assert.equal(clone.grid, original.grid);
        assert.equal(clone.start, original.start);
        assert.equal(clone.end, original.end);

        original.depthFirstSearch();
        assert.ok(original.nodesExplored > 0);
        assert.equal(clone.nodesExplored, 0);
    });
});

describe('animation queue', () => {
    test('runs queued steps in order, one per tick', () => {
        const calls = [];
        const delayedExec = makeDelayedExec(5);
        const { fn: tick, ms } = page.intervals.at(-1);
        assert.equal(ms, 5);

        delayedExec(() => calls.push('first'));
        delayedExec(() => calls.push('second'));

        tick();
        assert.deepEqual(calls, ['first']);
        tick();
        assert.deepEqual(calls, ['first', 'second']);
    });

    test('stops its timer and reports that it drained once the queue is empty', () => {
        let drained = 0;
        const delayedExec = makeDelayedExec(0);
        const intervalId = page.intervals.length;
        const { fn: tick } = page.intervals.at(-1);
        delayedExec.onDrain(() => drained++);
        delayedExec(noop);

        tick();
        assert.equal(drained, 0);
        assert.ok(!page.cleared.includes(intervalId));

        tick();
        assert.equal(drained, 1);
        assert.ok(page.cleared.includes(intervalId));
    });

    test('cancel stops the timer before its first tick and drops what was queued', () => {
        const calls = [];
        let drained = 0;
        const delayedExec = makeDelayedExec(5);
        const intervalId = page.intervals.length;
        const { fn: tick } = page.intervals.at(-1);
        delayedExec.onDrain(() => drained++);
        delayedExec(() => calls.push('step'));

        delayedExec.cancel();
        assert.ok(page.cleared.includes(intervalId));

        // A tick that was already due draws nothing and reports nothing
        tick();
        tick();
        assert.deepEqual(calls, []);
        assert.equal(drained, 0);
    });
});

describe('timing', () => {
    test('median takes the middle value, or the mean of the middle two', () => {
        assert.equal(page.median([3, 1, 2]), 2);
        assert.equal(page.median([4, 1, 3, 2]), 2.5);
        assert.equal(page.median([7]), 7);
    });

    test('times a search with drawing switched off', () => {
        let drawn = 0;
        const maze = deadEndMaze();
        maze.delayedExec = () => drawn++;

        const time = page.timeSearch(maze, 'breadthFirstSearch');

        assert.ok(time > 0 && Number.isFinite(time));
        assert.equal(drawn, 0);
        assert.equal(maze.nodesExplored, 0);
    });

    test('still measures a search far shorter than the clock rounds to', () => {
        // A clock that rounds down to whole milliseconds, as some browsers do.
        // One timed run of a 3x3 search would read 0ms on it.
        const coarse = loadScript({ now: () => Math.floor(performance.now()) });
        const maze = new coarse.Maze(3, null, noop);
        maze.generate();
        assert.ok(coarse.timeSearch(maze, 'depthFirstSearch') > 0);
    });

    test('fastest compares times as the cards show them, so equal cards tie', () => {
        assert.deepEqual(plain(page.fastest({ dfs: 0.5, bfs: 0.2, bds: 0.3 })), ['bfs']);
        // 0.121 and 0.124 both read 0.12ms
        assert.deepEqual(plain(page.fastest({ dfs: 0.121, bfs: 0.124, bds: 0.3 })), ['dfs', 'bfs']);
        // A tie no longer goes to whichever search is listed first
        assert.deepEqual(plain(page.fastest({ dfs: 0.3, bfs: 0.1, bds: 0.1 })), ['bfs', 'bds']);
        // 0.124 reads 0.12ms and 0.126 reads 0.13ms
        assert.deepEqual(plain(page.fastest({ dfs: 0.124, bfs: 0.126, bds: 0.3 })), ['dfs']);
    });

    test('the result line names one winner, or every search in a tie', () => {
        const fresh = loadScript();
        const card = (algo) => fresh.element('.card[data-algo="' + algo + '"]');
        const names = { dfs: 'Depth-first search', bfs: 'Breadth-first search', bds: 'Bidirectional search' };
        for (const algo of ['dfs', 'bfs', 'bds']) {
            fresh.element('.card[data-algo="' + algo + '"] h2').textContent = names[algo];
            fresh.element('.card[data-algo="' + algo + '"] .card-tag').textContent = algo.toUpperCase();
        }
        const result = () => fresh.element('result-value').textContent;

        fresh.highlightWinner({ dfs: 0.5, bfs: 0.2, bds: 0.3 });
        assert.equal(result(), 'Breadth-first search in 0.20ms');

        for (const algo of ['dfs', 'bfs', 'bds']) card(algo).classList.remove('winner');
        fresh.highlightWinner({ dfs: 0.121, bfs: 0.124, bds: 0.5 });
        assert.equal(result(), 'DFS and BFS, tied at 0.12ms');
        assert.ok(card('dfs').classList.contains('winner'));
        assert.ok(card('bfs').classList.contains('winner'));
        assert.ok(!card('bds').classList.contains('winner'));

        fresh.highlightWinner({ dfs: 0.1, bfs: 0.1, bds: 0.1 });
        assert.equal(result(), 'DFS, BFS and BDS, tied at 0.10ms');
    });
});

describe('page script', () => {
    test('loads against a stub DOM, races a maze on load and again on refresh', () => {
        const fresh = loadScript();
        const stat = (id) => fresh.elements.get(id).textContent;
        const busy = () => fresh.element('refresh').classList.contains('busy');
        // Ticks every running drawing queue (interval ids are 1-based
        // positions in fresh.intervals) until the race is drawn to the end
        const drawAll = () => {
            for (let ticks = 0; busy() && ticks < 20000; ticks++) {
                fresh.intervals.forEach(({ fn }, i) => { if (!fresh.cleared.includes(i + 1)) fn(); });
            }
            assert.ok(!busy());
        };

        const checkStats = () => {
            for (const algo of ['dfs', 'bfs', 'bds']) {
                assert.ok(stat('explored-' + algo) > 0, `${algo} explored no cells`);
                assert.match(stat('time-' + algo), /^\d+\.\d\dms$/);
                assert.ok(fresh.elements.get('stats-' + algo).classList.contains('solved'));
            }
        };

        // Until a search is drawn to the end, the board says it is searching
        assert.equal(stat('time-dfs'), 'searching…');
        drawAll();
        checkStats();
        fresh.elements.get('refresh').onclick();
        assert.equal(stat('time-bfs'), 'searching…');
        assert.ok(!fresh.elements.get('stats-bfs').classList.contains('solved'));
        drawAll();
        checkStats();
    });

    test('with reduced motion, each maze is drawn in its final state at once', () => {
        const busy = (page) => page.element('refresh').classList.contains('busy');
        const tickAll = (page) => page.intervals.forEach(({ fn }) => fn());

        // Animated: after one tick each, the three mazes are still drawing
        const animated = loadScript({ matchMedia: () => ({ matches: false }) });
        tickAll(animated);
        assert.ok(busy(animated));

        // Reduced motion: every step is drawn already, so one tick reports the result
        const still = loadScript({ matchMedia: (query) => ({ matches: query === '(prefers-reduced-motion: reduce)' }) });
        tickAll(still);
        assert.ok(!busy(still));
        assert.notEqual(still.element('result-value').textContent, '');
    });

    test('a second Generate before the first maze draws a step stops the first maze', () => {
        const fresh = loadScript();
        const result = () => fresh.element('result-value').textContent;
        const busy = () => fresh.element('refresh').classList.contains('busy');
        // Interval ids are 1-based positions in fresh.intervals
        const tickRun = (firstId) => {
            for (let id = firstId; id < firstId + 3; id++) {
                if (!fresh.cleared.includes(id)) fresh.intervals[id - 1].fn();
            }
        };

        // The maze drawn on load has three drawing queues (ids 1 to 3), none ticked yet
        assert.equal(fresh.intervals.length, 3);
        fresh.elements.get('refresh').onclick();
        assert.equal(fresh.intervals.length, 6);
        for (const id of [1, 2, 3]) assert.ok(fresh.cleared.includes(id), `queue ${id} still running`);

        // A tick of the first maze that was already due changes nothing
        for (const { fn } of fresh.intervals.slice(0, 3)) fn();
        assert.equal(result(), '');
        assert.ok(busy());

        // The second maze (ids 4 to 6) draws to the end and reports the winner
        for (let ticks = 0; busy() && ticks < 20000; ticks++) tickRun(4);
        assert.ok(!busy());
        assert.notEqual(result(), '');

        // The next Generate clears one timer per queue, not one per step drawn
        const clearedBefore = fresh.cleared.length;
        fresh.elements.get('refresh').onclick();
        assert.equal(fresh.cleared.length - clearedBefore, 3);
    });
});
