# Harvest Foundation Logic Model Builder

V4.0 is an offline tool for building a program logic model and choosing indicators. It opens in a browser as Community Project Mapper and requires no account.

If you have only the folder with the HTML file, read the next section. The later sections are for people who work with the source code.

## Open and use the tool

- To use the tool, open `Logic Model Builder V4.0.html` in a browser if your folder holds that file. If you have the source code, run the two build commands below, then open `dist/index.html`.
- In **Build**, add and connect statements in the Canvas. Select an Output or Outcome card and choose **See examples** to find indicators for that level. Track Activities through their linked Outputs.
- To browse examples before adding them to a model, open **Resources > Library: Results & Indicators**. A switch at the top of the page shows All, Results or Indicators (All is the default). The built-in library has 243 statements, 196 indicators, and five worked models.
- The browser autosaves your work. Use **Save** in Build to download an editable `.json` model. To reopen it on this or another device, use **Models > Open Existing > Choose Editable File**.
- **Export** creates a Word model, Excel tracking table, PNG or SVG diagram, or a printable view for saving as PDF. The Feedback and Bug Report forms keep entries on the page and clear them when closed.

## Build from source

Use Node.js 20.19 or later in the 20.x series, or Node.js 22.12 or later. npm installs the dependencies for the build. Opening the built tool requires only a browser.

Download the repository (Code > Download ZIP) or clone it, then open a terminal in its folder. `npm ci` needs an internet connection.

```sh
npm ci
npm run build
```

- `dist/index.html` contains the application and the built-in library in a single file.
- `dist/library/logic-model-library.js` and `dist/library/logic-model-library.json` contain the same library data in two formats.
- `npm run dev` starts the local development server. For a release check, also open the production HTML directly from disk and test saved models, indicator selection, and exports.

## Deploy

The tool is a static page. It needs no server code, database or account.

1. Run `npm ci` and `npm run build`.
2. Copy `dist/index.html` to a web host, an intranet or a shared drive. You can rename it.
3. To supply a library file with it, copy `dist/library/logic-model-library.js` into the same folder.
4. Open the page at its final address. Check that the library loads, that a saved model reopens, and that Word and Excel export.

Saved work stays in each person's browser, for the address where the page was opened. Before you move the page to a new address, ask users to save their models to a file.

To update the content, edit the files in `data/`, set the new date in `data/library-info.json`, rebuild and replace the hosted files.

## Package or replace the library

The HTML can be distributed on its own. To supply an automatically loaded library alongside it, copy `dist/library/logic-model-library.js` to the same folder as the HTML or place it in a subfolder named `Library file (optional)`. Keep those paths when distributing the files. The tool checks beside the HTML first.

To select a library manually, use **Resources > Library: Results & Indicators > Library Options > Choose Library File** and choose a `.json` or `.js` library. A current, valid selected file takes priority over the adjacent library and the built-in library. **Library Options** shows the active source and lets you switch back to the built-in or available folder library. Library changes preserve the statements and indicators already in saved models.

## Maintain the source

| Path | Purpose |
| --- | --- |
| [`src/`](src/) | Browser interface, model state, library loading, and export generation |
| [`config/presets/`](config/presets/) | Supported four- and five-level model definitions |
| [`data/`](data/) | Release statements, indicators, worked models, and links between statements and indicators |
| [`schemas/`](schemas/) | JSON schemas for source data, presets, and saved models |
| [`scripts/build-library.mjs`](scripts/build-library.mjs) | Builds the optional library files from the release data |

Keep existing level and library IDs stable when editing data or presets, since saved models use them. Update the release date in `data/library-info.json` when the built-in library changes, then rebuild the application and library together.

## Copyright and license

The Harvest Foundation holds copyright. This work is released under the MIT License. See [LICENSE](LICENSE).

Design and development by M&E Studio (Logic Lab, LLC). Interface icons are from [Lucide](https://lucide.dev/) under the ISC license.

The built HTML file carries the licenses of its third-party code in a comment near the top. The source code lists them in [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md).
