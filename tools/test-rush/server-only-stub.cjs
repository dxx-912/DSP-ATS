/* eslint-disable @typescript-eslint/no-require-imports -- a CommonJS preload, run before tsx */
// The runner imports a few of the app's server modules (the roster). They are marked
// server-only for Next's bundler. In this Node process they are fine to load, so the
// "server-only" module is put in the require cache already loaded, with nothing in it.
const Module = require("node:module");
const file = require("node:fs").realpathSync(require.resolve("server-only", { paths: [process.cwd()] }));
const stub = new Module(file);
stub.filename = file;
stub.loaded = true;
stub.exports = {};
require.cache[file] = stub;
