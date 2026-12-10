import { lstatSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';

export function isPathWithin(parentPath, candidatePath) {
  const relative = path.relative(parentPath, candidatePath);
  return relative === ''
    || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

export function pathsOverlap(leftPath, rightPath) {
  return isPathWithin(leftPath, rightPath) || isPathWithin(rightPath, leftPath);
}

/**
 * Resolve an absolute path through its nearest existing ancestor. This gives a
 * canonical path for a not-yet-created directory without following a guessed
 * suffix, while still resolving every existing symlink in its ancestry.
 */
export function resolvePathWithExistingAncestor(value, label = 'Path') {
  if (typeof value !== 'string' || !value.trim() || !path.isAbsolute(value)) {
    throw new Error(`${label} must be a non-empty absolute path.`);
  }

  const requestedPath = path.resolve(value);
  let cursor = requestedPath;
  const missingSegments = [];

  while (true) {
    let linkStat;
    try {
      linkStat = lstatSync(cursor);
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes(error?.code)) throw error;
      const parent = path.dirname(cursor);
      if (parent === cursor) throw new Error(`${label} has no resolvable existing ancestor.`);
      missingSegments.unshift(path.basename(cursor));
      cursor = parent;
      continue;
    }

    let targetStat;
    let realExistingPath;
    try {
      targetStat = statSync(cursor);
      realExistingPath = realpathSync(cursor);
    } catch (error) {
      throw new Error(`${label} contains an unresolved or dangling symbolic link: ${error?.message ?? 'path error'}`);
    }
    if (missingSegments.length && !targetStat.isDirectory()) {
      throw new Error(`${label} has a non-directory parent.`);
    }

    return {
      path: path.resolve(realExistingPath, ...missingSegments),
      requestedPath,
      existingPath: cursor,
      exists: missingSegments.length === 0,
      isSymbolicLink: linkStat.isSymbolicLink(),
      stat: targetStat,
    };
  }
}
