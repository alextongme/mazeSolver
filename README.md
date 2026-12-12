# Maze Lab

[![CI](https://github.com/alextongme/mazeSolver/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/alextongme/mazeSolver/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

Three search algorithms race through the same randomly generated maze, side by side, so you can see how
differently each one explores before it finds the route.

**Live demo: [alextong.me/maze](https://alextong.me/maze?utm_source=github&utm_medium=bio&utm_campaign=evergreen&utm_content=footer)**

![Maze Lab: depth-first, breadth-first and bidirectional search racing through the same maze](./docs/maze.gif)

## What it does

- Builds a new 40 by 40 maze on every load and every click of **Generate maze**.
- Solves that one maze three ways: depth-first search, breadth-first search and bidirectional breadth-first search.
- Draws each search as it goes: the cells it explored, then the route it found.
- Reports three numbers for each search: cells explored, route length and time taken. The fastest search is marked
  "Fastest", and searches whose times read the same share the mark as a tie.
- An **Animation delay** slider (0 to 50 ms a step) slows the drawing down for the next maze, so the order of exploration is easy to follow.
- With reduced motion switched on in the system settings, each maze appears in its final state at once.
- Looks like an 8-bit falling-block arcade game: bevelled blocks on a black screen, pixel type, and pixel icons. Each
  search lights up the cells it explores in its own block colour (cyan for depth-first, purple for breadth-first, green
  for bidirectional), the route is yellow, and the start and finish are a white play button and star.

## How it works

### The maze

The grid starts with every wall up. Randomized Prim's algorithm then carves it:

1. Put one cell in the maze.
2. Keep a list of walls between a cell that is in the maze and one that is not.
3. Pick a wall from the list at random, knock it down and add the cell behind it.
4. Drop every wall that now leads to a cell already in the maze.
5. Repeat until all 1,600 cells are in.

The result is a spanning tree: every cell can be reached, and there is exactly one route between any two cells. So
all three searches end on the same route, and what differs is how much of the maze each one had to look at.

### The three searches

| Search | How it explores | What to watch for |
|---|---|---|
| Depth-first | Follows one corridor as far as it goes, then backs up to the last junction | Cheap on a lucky first turn, and nearly the whole maze on an unlucky one |
| Breadth-first | Visits every cell one step away, then two steps, then three | A steady flood outward from the start |
| Bidirectional breadth-first | Runs two breadth-first searches, one from each end, until they meet | Two smaller floods in place of one large one |

### Timing

Each search runs once to completion and pushes one drawing step per explored cell onto its own queue. A timer plays
that queue back onto the canvas, so the animation delay never changes the result.

The time on each card comes from separate runs with drawing switched off. One timed run is not enough: a search on
this maze takes about a millisecond or less, and some browsers round `performance.now()` to a whole millisecond, so
a single run would often read 0.00ms. Instead each search is timed in five batches. A batch repeats the search until
at least 4 ms have passed and divides by the number of runs, and the card shows the median batch.

The cards show times to a hundredth of a millisecond. When two or three read the same, they share the "Fastest" mark
and the result line calls it a tie.

## Run it locally

There is nothing to install and no build step. Clone the repository and open `index.html` in a browser.

```
git clone https://github.com/alextongme/mazeSolver.git
open mazeSolver/index.html
```

## Tests

```
node --test tests/*.test.js
```

The tests cover the maze generator (every cell connected, no loops), the three searches (correct route on known
mazes, shortest route for breadth-first search, no route when the end is walled off) the timing (median of
repeated runs with drawing off, ties shown as ties) and the drawing queue (a new maze stops the last one's drawing,
even before its first step). They load `script.js` unchanged
in a Node sandbox and need no dependencies. CI runs them on Node 24.

## Project layout

| File | What is in it |
|---|---|
| `index.html` | The page: controls, map key and one maze per search |
| `script.js` | The `Maze` class (generation, the three searches, canvas drawing), the drawing queue and the stats |
| `style.css` | Layout and the arcade palette, which the canvases read too |
| `favicon.svg`, `favicon-32.png`, `apple-touch-icon.png` | The tab and home-screen icons |
| `tests/` | The test suite and the sandbox that loads `script.js` into Node |

## Built with

Plain HTML, CSS and JavaScript, drawn on `<canvas>`. No framework, no dependencies, no bundler. Hosted on Vercel and shown inside alextong.me at the live demo link above.

## Status

Finished and live. First built in February 2021, redesigned as an 8-bit arcade game in December 2026.

## License

[MIT](./LICENSE)

---

Built by [Alex Tong](https://alextong.me/?utm_source=github&utm_medium=bio&utm_campaign=evergreen&utm_content=footer).
