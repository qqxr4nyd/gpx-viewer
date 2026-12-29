'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  haversineMeters,
  elevationTotals,
  formatDistance,
  formatDuration,
} = require('../app.js');

test('haversineMeters measures one degree of latitude', () => {
  const distance = haversineMeters(
    { lat: 33, lon: 132 },
    { lat: 34, lon: 132 },
  );
  assert.ok(Math.abs(distance - 111195) < 5);
});

test('elevationTotals ignores changes below the threshold', () => {
  const points = [100, 101, 102, 104, 103, 100, 99, 105]
    .map((ele) => ({ ele }));
  assert.deepEqual(elevationTotals(points), { gain: 9, loss: 4 });
});

test('formatters produce compact Japanese labels', () => {
  assert.equal(formatDistance(850), '850 m');
  assert.equal(formatDistance(6220), '6.22 km');
  assert.equal(formatDuration(2 * 60 * 60 * 1000 + 41 * 60 * 1000), '2時間41分');
});
