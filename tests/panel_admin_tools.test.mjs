import test from 'node:test';
import assert from 'node:assert/strict';
import {jalaliDateString, renewalsPage} from '../public/assets/panel/admin-tools.js';

test('renewal editing displays the correct Jalali date across Nowruz and leap days', () => {
  assert.equal(jalaliDateString('2024-03-19'), '1402/12/29');
  assert.equal(jalaliDateString('2024-03-20'), '1403/01/01');
  assert.equal(jalaliDateString('2025-03-20'), '1403/12/30');
  assert.equal(jalaliDateString('2025-03-21'), '1404/01/01');
});

test('renewal form uses the Jalali picker and keeps the Gregorian value in the API field', async () => {
  const {html} = await renewalsPage({call: async () => ({items: []})}, () => {}, () => {});
  assert.match(html, /data-jdp-target-value-type="gregorian"/);
  assert.match(html, /id="renewal-expires-gregorian" name="expires_on" type="hidden"/);
  assert.doesNotMatch(html, /name="expires_on" type="date"/);
});
