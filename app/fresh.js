'use strict';
/*
  Writing Planning Tool: keeping up with its own files.

  The app's pages are read from disk each time, but a program goes on with the code it started
  with. So the app's two programs (server.js, and connector.js, which runs for as long as the
  Claude app does) look, before they answer, whether their files are still what they loaded, and
  if they aren't, load them again and go on with that. Neither has to be started again when the
  app is updated.
*/
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// The app's own files that are loaded, and what's in them as one number: null when one can't be
// read just now.
const loaded = () => Object.keys(require.cache).filter((f) => f.startsWith(__dirname + path.sep));
function codeIn(files) {
  try { return files.reduce((sum, f) => sum.update(fs.readFileSync(f)), crypto.createHash('sha1')).digest('hex'); } catch { return null; }
}

// The files loaded so far, for a program to ask once it has loaded what it needs.
function watch() {
  const files = loaded();
  let code = codeIn(files);
  return {
    // Whether what's in them has changed (since they were loaded, or last tried).
    changed() {
      const now = codeIn(files);
      return !!now && now !== code;
    },
    // Loads them all again, and gives what one of them (main) has to offer now. When they can't be
    // run it throws, and everything is as it was.
    again(main) {
      const was = files.map((f) => [f, require.cache[f]]);
      code = codeIn(files);
      try {
        for (const f of files) delete require.cache[f];
        return require(main);
      } catch (e) {
        for (const f of loaded()) delete require.cache[f];
        for (const [f, m] of was) if (m) require.cache[f] = m;
        throw e;
      }
    }
  };
}

module.exports = { watch };
