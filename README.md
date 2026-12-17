# Labrys

[![CI](https://github.com/alextongme/mazeSolver/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/alextongme/mazeSolver/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

Three search algorithms race through the same randomly generated labyrinth at the same time, each in a cup of its own,
so you can watch how differently each one explores before it reaches the centre. The page is painted like
a Greek vase: the Minotaur and Theseus stand either side of the three cups, and the name is the labrys, the double axe of Minoan Crete that the word
labyrinth is often traced to.

**Live demo: [alextong.me/labrys](https://alextong.me/labrys?utm_source=github&utm_medium=bio&utm_campaign=evergreen&utm_content=footer)**

![Labrys: the Minotaur and Theseus either side of three cups set in a triangle, each holding the same round labyrinth, painted by one search in black glaze, red or white](./docs/labrys.jpg)

## What it does

- Builds a new round labyrinth on every load and every click of **Generate maze**: a circle of 481 cells cut from a
  25 by 25 grid, with the Minotaur at the centre and the way in on the rim, at the cell farthest from the centre.
- Copies that labyrinth into three cups, set in a triangle on a wide screen and in a column on a phone, and runs depth-first search, breadth-first search and
  bidirectional breadth-first search, one in each cup, at the same time, one step each per tick.
- Paints the cells each search reaches in its own colour: black glaze for depth-first, added red for
  breadth-first and added white for bidirectional. A wall between two black cells is incised back to the clay.
- Each search, once it reaches the Minotaur, lays Ariadne's thread, the route from the way in to the centre.
- On a phone the Minotaur and Theseus face each other, whole, under the title, and the three cups follow below them.
- Both figures are jointed, and their parts move: the Minotaur tosses his head, flicks an ear, swishes his tail, weighs
  the ball in his hand and paws the ground; Theseus looks about, swings the clew, whose thread stays on the ground, and
  now and then raises his sword. With reduced motion they stand still.
- The race board counts each search's explored cells as they are drawn, then shows the time it took. The fastest
  search is marked "fastest", and searches whose times read the same share the mark as a tie.
- An **Animation delay** slider (0 to 50 ms a step) slows the drawing down for the next maze, so the order of exploration is easy to follow.
- With reduced motion switched on in the system settings, the race appears in its final state at once.
- All the artwork is original SVG drawn in code: no stock art and no photos.

## How it works

### The maze

The grid starts with every wall up. Randomized Prim's algorithm then carves it:

1. Put one cell in the maze.
2. Keep a list of walls between a cell that is in the maze and one that is not.
3. Pick a wall from the list at random, knock it down and add the cell behind it.
4. Drop every wall that now leads to a cell already in the maze.
5. Repeat until every cell inside the circle is in.

The result is a spanning tree: every cell can be reached, and there is exactly one route between any two cells. So
all three searches end on the same route, and what differs is how much of the maze each one had to look at.

### The three searches

| Search | How it explores | What to watch for |
|---|---|---|
| Depth-first | Follows one corridor as far as it goes, then backs up to the last junction | Cheap on a lucky first turn, and nearly the whole maze on an unlucky one |
| Breadth-first | Visits every cell one step away, then two steps, then three | A steady flood outward from the start |
| Bidirectional breadth-first | Runs two breadth-first searches, one from each end, until they meet | Two smaller floods in place of one large one |

### The race

Each search runs once to completion and pushes one drawing step per explored cell onto its own queue. Three timers
play the queues back together, one step each per tick, so the race on screen is a race in steps: the search that
looked at the fewest cells reaches the Minotaur first. The
animation delay never changes the result.

### Timing

The time on the board comes from separate runs with drawing switched off. One timed run is not enough: a search on
this maze takes about a millisecond or less, and some browsers round `performance.now()` to a whole millisecond, so
a single run would often read 0.00ms. Instead each search is timed in five batches. A batch repeats the search until
at least 4 ms have passed and divides by the number of runs, and the board shows the median batch.

The board shows times to a hundredth of a millisecond. When two or three read the same, they share the "fastest" mark.
Steps and time usually agree, but not always: bidirectional search does more work per step, so the search that
finishes drawing first is not always the one marked fastest.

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

The tests cover the maze generator (every cell connected, no loops, the round labyrinth and its way in), the three
searches (correct route on known mazes, shortest route for breadth-first search, no route when the end is walled
off), the race (a cell keeps the colour of the first search to reach it), the timing (median of repeated runs with
drawing off, ties shown as ties) and the drawing queue (a new maze stops the last one's drawing, even before its
first step). They load `script.js` unchanged
in a Node sandbox and need no dependencies. CI runs them on Node 24.

## Project layout

| File | What is in it |
|---|---|
| `index.html` | The page: the painted scene, the controls, the race board and the labyrinth |
| `script.js` | The `Maze` class (generation, the three searches, canvas drawing), the drawing queues and the race board |
| `style.css` | Layout, the vase palette (which the canvas reads too) and the scene's idle motion |
| `favicon.svg`, `favicon-32.png`, `apple-touch-icon.png` | The tab and home-screen icons |
| `tests/` | The test suite and the sandbox that loads `script.js` into Node |

## Built with

Plain HTML, CSS and JavaScript, drawn on `<canvas>`. No framework, no dependencies, no bundler. Hosted on Vercel and shown inside alextong.me at the live demo link above.

## Status

Finished and live. First built in February 2021 as Maze Lab, and restyled as Labrys, a Greek vase-painting labyrinth, in December 2026.

## License

[MIT](./LICENSE)

---

Built by [Alex Tong](https://alextong.me/?utm_source=github&utm_medium=bio&utm_campaign=evergreen&utm_content=footer).
