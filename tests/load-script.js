'use strict';

// Loads ../script.js the way the browser does (as a classic script) inside a
// node:vm sandbox with a small fake DOM. script.js itself is not modified and
// has no exports, so the page keeps loading it with a plain <script> tag.

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPT_PATH = path.join(__dirname, '..', 'script.js');
const SOURCE = fs.readFileSync(SCRIPT_PATH, 'utf8');

const noop = () => {};

// Only the canvas calls script.js makes. An unknown call throws, on purpose.
function makeCanvasContext() {
    return {
        fillRect: noop,
        clearRect: noop,
        save: noop,
        restore: noop,
        beginPath: noop,
        closePath: noop,
        moveTo: noop,
        lineTo: noop,
        arc: noop,
        fill: noop,
    };
}

function makeElement() {
    const classes = new Set();
    const ctx = makeCanvasContext();
    return {
        textContent: '',
        width: 0,
        height: 0,
        classList: {
            add: (name) => classes.add(name),
            remove: (name) => classes.delete(name),
            contains: (name) => classes.has(name),
        },
        getContext: () => ctx,
    };
}

function loadScript() {
    const elements = new Map(); // id or selector -> fake element
    const intervals = []; // every setInterval call, so tests can tick by hand
    const cleared = []; // every id passed to clearInterval

    const lookup = (key) => {
        if (!elements.has(key)) elements.set(key, makeElement());
        return elements.get(key);
    };

    const context = vm.createContext({
        document: { getElementById: lookup, querySelector: lookup },
        performance: { now: () => performance.now() },
        setInterval: (fn, ms) => {
            intervals.push({ fn, ms });
            return intervals.length;
        },
        clearInterval: (id) => {
            cleared.push(id);
        },
    });

    vm.runInContext(SOURCE, context, { filename: SCRIPT_PATH });

    // Top-level `class` and `const` are not properties of the global object,
    // so a second script in the same context reads them out.
    const api = vm.runInContext('({ Maze, Node, makeDelayedExec })', context);

    return { ...api, elements, intervals, cleared };
}

module.exports = { loadScript };
