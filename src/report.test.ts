import assert from "node:assert/strict";
import { test } from "node:test";

import type { Example } from "./classifier.js";
import { errorsBySituation } from "./report.js";

test("errorsBySituation compte les erreurs de chaque situation, dans un ordre fixe", () => {
  const example = (y: 0 | 1): Example => ({ source: "", y, train: [], views: {} });
  const scores = { screenshot: [0.1, 0.9], bands: [0.9, 0.9], plain: [0.9, 0.1] };
  assert.deepEqual(errorsBySituation([example(1), example(0)], scores, 0.5), [
    { falsePositives: 0, missed: 0 },
    { falsePositives: 1, missed: 0 },
    { falsePositives: 1, missed: 1 },
  ]);
});
