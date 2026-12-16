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
        stroke: noop,
        translate: noop,
        scale: noop,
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

// options.now replaces performance.now, to stand in for a coarser clock.
// options.matchMedia, if given, stands in for window.matchMedia.
function loadScript(options = {}) {
    const elements = new Map(); // id or selector -> fake element
    const intervals = []; // every setInterval call, so tests can tick by hand
    const cleared = []; // every id passed to clearInterval

    const lookup = (key) => {
        if (!elements.has(key)) elements.set(key, makeElement());
        return elements.get(key);
    };

    const context = vm.createContext({
        document: { getElementById: lookup, querySelector: lookup },
        performance: { now: options.now || (() => performance.now()) },
        setInterval: (fn, ms) => {
            intervals.push({ fn, ms });
            return intervals.length;
        },
        clearInterval: (id) => {
            cleared.push(id);
        },
        // The figures are built from SVG path strings; nothing reads them back
        Path2D: class Path2D {},
    });

    if (options.matchMedia) context.matchMedia = options.matchMedia;

    vm.runInContext(SOURCE, context, { filename: SCRIPT_PATH });

    // Top-level `class` and `const` are not properties of the global object,
    // so a second script in the same context reads them out.
    const api = vm.runInContext('({ Maze, Node, makeDelayedExec, median, timeSearch, fastest, highlightWinner })', context);

    // element(selector) is the fake element the script gets for that id or selector
    return { ...api, elements, element: lookup, intervals, cleared };
}

module.exports = { loadScript };
