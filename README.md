# \LaTeX\text{type}

A typing game for LaTeX. You see a rendered equation and type its source; any notation that renders the same is accepted.
The game has five modes: practice, compete, survival, multiplayer and learn.

This copy is a static site with no server.
- Practice, compete, survival and learn all work.
- Progress, ratings and history are kept in your own browser (localStorage). They are unofficial.
- Multiplayer rooms need a room service, which this copy does not have.

## Equations

The bank holds 337,994 equations from 160,427 arXiv papers. Every equation cites its paper (arXiv id, title, authors).

| Source | Equations | Terms |
| --- | --- | --- |
| Paper abstracts (arXiv metadata) | 336,546 | arXiv releases descriptive metadata, abstracts included, under [CC0 1.0](https://info.arxiv.org/help/api/tou.html) |
| Full text of papers under CC BY / CC BY-SA / CC0 / public domain | 1,448 | The paper's own licence, recorded per paper in `data/manifest.json` |

Equations from papers under arXiv's default non-exclusive licence are not included. That licence does not let third parties redistribute the content ([arXiv reuse policy](https://info.arxiv.org/help/license/reuse.html)).

To have an equation or paper removed, open an issue with its arXiv id. Removed items go on the takedown list in `data/manifest.json`.

This project is not affiliated with or endorsed by arXiv. Thank you to arXiv for use of its open access interoperability.

## Running locally

Run `python3 -m http.server` in this folder, then open http://localhost:8000. Rendering uses [KaTeX](https://katex.org) (MIT licence), which is bundled in `kx/`.
