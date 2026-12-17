# \LaTeX\text{type}

A typing game for LaTeX. You see a rendered equation and type its source; any notation that renders the same is accepted.
The game has five modes: practice, compete, survival, multiplayer and learn.

This copy is a static site with no server of its own.
- Practice, compete, survival and learn run entirely in your browser.
- Multiplayer rooms, including contests and ranked matches, run through free public MQTT relays: `broker.emqx.io`, then `broker.hivemq.com`, then `test.mosquitto.org`, tried in that order (see `relay.js`). The relays are public and unauthenticated, so anyone can read room traffic. Only guest names, room settings and match progress are sent.
- Progress, ratings and history are kept in each player's browser (localStorage). Each browser computes its own results, so ratings are unofficial.

## Equations

The bank holds 176,298 complete mathematical statements from 96,918 arXiv papers. Every equation cites its paper (arXiv id, title, authors).

Short equations taken from abstracts and from inline proof text are kept only if they are complete statements. That means:
- a relation (=, ≤, ∈, →, ⊂, …) with a real expression on each side;
- well formed at both ends;
- not a measured value or a bare parameter setting;
- taken from a mathematics paper.

| Source | Equations | Terms |
| --- | --- | --- |
| Paper abstracts (arXiv metadata) | 175,326 | arXiv releases descriptive metadata, abstracts included, under [CC0 1.0](https://info.arxiv.org/help/api/tou.html) |
| Full text of papers under CC BY / CC BY-SA / CC0 / public domain | 972 | The paper's own licence, recorded per paper in `data/manifest.json` |

Equations from papers under arXiv's default non-exclusive licence are not included. That licence does not let third parties redistribute the content ([arXiv reuse policy](https://info.arxiv.org/help/license/reuse.html)).

To have an equation or paper removed, open an issue with its arXiv id. Removed items go on the takedown list in `data/manifest.json`.

This project is not affiliated with or endorsed by arXiv. Thank you to arXiv for use of its open access interoperability.

## Fields and topics

The field picker in practice and learn has two kinds of entries:
- Fields are groups of arXiv categories.
- Topics are tags found in each paper's title and abstract (see `topics.py` in the build scripts). There are 13 topics: theoretical computer science, plus 12 areas of probability (probability foundations, stochastic processes, stochastic calculus, stochastic differential equations, SPDEs, Malliavin calculus, rough path theory, large deviations, random matrix theory, interacting particle systems, Gaussian processes and percolation theory).

## Running locally

Run `python3 -m http.server` in this folder, then open http://localhost:8000. Rendering uses [KaTeX](https://katex.org) (MIT licence), which is bundled in `kx/`. Rooms use [MQTT.js](https://github.com/mqttjs/MQTT.js) (MIT licence), which is bundled in `vendor/`.
