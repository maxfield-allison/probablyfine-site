import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { art, artHash, artSvg, getArtSpritePaths, retainedArtHash } from '../src/lib/living-header-art.ts';

const retainedSvg = readFileSync(new URL('../src/lib/living-header-previous.svg', import.meta.url), 'utf8');

test('emits both hashed paths with their own sprite bytes after an art change', () => {
  const changedSvg = '<svg xmlns="http://www.w3.org/2000/svg"/>\n';

  const paths = getArtSpritePaths(changedSvg, retainedSvg);

  assert.deepEqual(paths, [
    { params: { hash: 'fb91f9a03c' }, props: { svg: changedSvg } },
    { params: { hash: retainedArtHash }, props: { svg: retainedSvg } },
  ]);
});

test('emits one path when the current and retained sprites are identical', () => {
  const paths = getArtSpritePaths(retainedSvg, retainedSvg);

  assert.deepEqual(paths, [{ params: { hash: retainedArtHash }, props: { svg: retainedSvg } }]);
});

test('rejects retained bytes that do not match their hash', () => {
  assert.throws(
    () => getArtSpritePaths(artSvg, `${retainedSvg}\n`),
    /Retained living header sprite hashes to [a-f0-9]{10}, expected [a-f0-9]{10}/,
  );
});

test('the header references the generated current sprite', () => {
  const [current] = getArtSpritePaths(artSvg, retainedSvg);

  assert.equal(current.params.hash, artHash);
  assert.equal(current.props.svg, artSvg);
  assert.equal(art.forest, `/lh/${artHash}.svg#lh-forest`);
});
