import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const loadNext = createRequire(import.meta.url);
const main = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

// Windows can transiently deny output-directory creation while Next writes
// generated files. Retry only EPERM inside this build's output tree.
function outputDirectory(value, root) {
  if (typeof value !== 'string') return false;
  const relative = path.relative(root, path.resolve(value));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}
async function retryMkdir(operation, wait = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  for (let attempt = 0; ; attempt++) {
    try { return await operation(); }
    catch (error) {
      if (error.code !== 'EPERM' || attempt === 4) throw error;
      await wait(150 * (attempt + 1));
    }
  }
}
function installBuildMkdirRetry(fs, root) {
  const promiseMkdir = fs.promises.mkdir.bind(fs.promises);
  fs.promises.mkdir = (directory, options) => outputDirectory(directory, root)
    ? retryMkdir(() => promiseMkdir(directory, options))
    : promiseMkdir(directory, options);
  const callbackMkdir = fs.mkdir.bind(fs);
  fs.mkdir = (directory, options, callback) => {
    if (typeof options === 'function') { callback = options; options = undefined; }
    if (!outputDirectory(directory, root)) return callbackMkdir(directory, options, callback);
    retryMkdir(() => new Promise((resolve, reject) => {
      callbackMkdir(directory, options, (error, created) => error ? reject(error) : resolve(created));
    })).then(created => callback(null, created), error => callback(error));
  };
}
export { retryMkdir, outputDirectory, installBuildMkdirRetry };
if (process.platform === 'win32' && (main || process.env.RETLEX_BUILD_FS_RETRY === '1')) {
  installBuildMkdirRetry(fs, path.resolve('.next-retlex'));
}
if (main) {
  if (process.platform === 'win32') {
    // Next prerenders in child processes. Apply the same bounded policy there.
    process.env.RETLEX_BUILD_FS_RETRY = '1';
    process.env.NODE_OPTIONS = (process.env.NODE_OPTIONS || '') + ' --import "' + import.meta.url + '"';
  }
  const next = loadNext.resolve('next/dist/bin/next');
  process.argv = [process.execPath, next, 'build', '--webpack'];
  loadNext(next);
}
