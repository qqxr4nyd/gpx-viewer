'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  haversineMeters,
  elevationTotals,
  formatDistance,
  formatDuration,
  segmentProgress,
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

test('segmentProgress interpolates the point at the current time', () => {
  const points = [
    { lat: 35, lon: 139, ele: 100, time: 0 },
    { lat: 36, lon: 141, ele: 300, time: 1000 },
    { lat: 37, lon: 142, ele: 400, time: 2000 },
  ];

  assert.deepEqual(segmentProgress(points, -1), []);
  assert.deepEqual(segmentProgress(points, 500), [
    points[0],
    { lat: 35.5, lon: 140, ele: 200, time: 500, name: '' },
  ]);
  assert.deepEqual(segmentProgress(points, 2000), points);
});

test('formatters produce compact Japanese labels', () => {
  assert.equal(formatDistance(850), '850 m');
  assert.equal(formatDistance(6220), '6.22 km');
  assert.equal(formatDuration(2 * 60 * 60 * 1000 + 41 * 60 * 1000), '2時間41分');
});
