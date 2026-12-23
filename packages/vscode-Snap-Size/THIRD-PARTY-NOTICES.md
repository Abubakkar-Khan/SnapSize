# Third-Party Notices

> SnapSize itself is proprietary software. Copyright (c) 2026 Areeb Khan, Abu Bakar, Abdul Wase, and Umar Aftaab. All rights reserved. See [LICENSE](LICENSE). The notices below cover third-party inspiration and dependencies only.

## import-cost (design inspiration)

SnapSize's inline import-size measurement was inspired by
[import-cost](https://github.com/wix/import-cost), © Wix.com, MIT licensed.
The SnapSize measurement engine was independently re-implemented for this
project (see CONTRIBUTIONS.md for the architectural differences); no
import-cost source code is included in this repository.

MIT License — Copyright (c) Wix.com

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Runtime dependencies

SnapSize depends on unmodified npm packages, each under its own license
(MIT unless noted): webpack, @babel/parser, @babel/traverse, @babel/types,
terser-webpack-plugin (BSD-2-Clause), css-loader, memfs, filesize, chai,
mocha, and others. Their licenses are shipped in each package under
`node_modules/<pkg>/LICENSE`. Python analysis uses the Python interpreter's
standard `ast` module via the locally installed Python 3 runtime
(PSF License, invoked as an external process — no code is bundled).
