import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AVATAR_SWATCHES,
  isCustomDataAvatar,
  MAX_AVATAR_DATA_URL_LEN,
  safeAvatarColor,
  safeAvatarPhotoURL,
} from './avatar';

test('safeAvatarPhotoURL allows https, http, and safe raster data URLs', () => {
  assert.equal(safeAvatarPhotoURL('https://lh3.googleusercontent.com/a/abc'), 'https://lh3.googleusercontent.com/a/abc');
  assert.equal(safeAvatarPhotoURL('http://example.com/pic.png'), 'http://example.com/pic.png');
  const smallWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
  assert.equal(safeAvatarPhotoURL(smallWebp), smallWebp);
  assert.equal(isCustomDataAvatar(smallWebp), true);
});

test('safeAvatarPhotoURL rejects javascript, svg data URLs, and oversized payloads', () => {
  assert.equal(safeAvatarPhotoURL('javascript:alert(1)'), undefined);
  assert.equal(safeAvatarPhotoURL('data:image/svg+xml;base64,PHN2Zy8+'), undefined);
  assert.equal(safeAvatarPhotoURL('data:text/html;base64,PHNjcmlwdD4='), undefined);
  const tooBig = 'data:image/jpeg;base64,' + 'A'.repeat(MAX_AVATAR_DATA_URL_LEN + 10);
  assert.equal(safeAvatarPhotoURL(tooBig), undefined);
  assert.equal(safeAvatarPhotoURL('   '), undefined);
});

test('safeAvatarColor falls back cleanly and normalizes legacy yellow/orange hues', () => {
  assert.equal(safeAvatarColor(undefined), AVATAR_SWATCHES[0].hex);
  assert.equal(safeAvatarColor('not-a-color'), AVATAR_SWATCHES[0].hex);
  assert.equal(safeAvatarColor('#f59e0b'), AVATAR_SWATCHES[0].hex);
  assert.equal(safeAvatarColor('#312e81'), '#312e81');
  assert.equal(safeAvatarColor('#155e75'), '#155e75');
});
