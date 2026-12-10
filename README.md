# mazeSolver

[![CI](https://github.com/alextongme/mazeSolver/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/alextongme/mazeSolver/actions/workflows/ci.yml)

Graph algorithm visualizer to compare the efficiencies of various popular algorithms: Depth First Search, Breadth-First
Search, and Bidirectional Breadth-First Search. Object-oriented maze generation engine built using Prim's algorithm.

## Tests

The tests cover the maze generator (every cell connected, no loops) and the three searches (correct route on known
mazes, shortest route for breadth-first search, no route when the end is walled off). They load `script.js` unchanged
in a Node sandbox and need no dependencies. CI runs them on Node 24:

```
node --test tests/*.test.js
```
