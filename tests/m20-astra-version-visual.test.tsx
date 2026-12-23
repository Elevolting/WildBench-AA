import {test} from "node:test";
import assert from "node:assert/strict";
import {renderToStaticMarkup} from "react-dom/server";
import {BenchmarkEditionView} from "../src/app/builder/chart-library/benchmark-edition-view";
import {astraVersionExample} from "../src/app/builder/chart-library/astra-version-example";
import {readChartSpec} from "../src/shared/charts/chart-spec";

test("actual edition view renders all source rows, unequal protocols and unreported cells without shared bars",()=>{
  const spec=readChartSpec(JSON.stringify(astraVersionExample.spec));
  if(spec.kind!=="benchmark-editions")throw new Error("wrong chart kind");
  const html=renderToStaticMarkup(<BenchmarkEditionView spec={spec} paletteMode="provider" dark={false}/>);
  assert.equal((html.match(/data-benchmark-axes="independent"/g)||[]).length,3);
  assert.equal((html.match(/不共用长度标尺，不计算跨版差值/g)||[]).length,3);
  assert.equal((html.match(/data-testid="benchmark-edition-value"/g)||[]).length,66);
  assert.equal((html.match(/aria-label="[^"]*未报告"/g)||[]).length,18);
  assert.match(html,/data-model="GPT-6.3 Astra \(max\)" data-value="61"/);
  assert.match(html,/data-model="GPT-6.3 Astra \(persistent\)" data-value="63"/);
  assert.doesNotMatch(html,/width:[\d.]+%/);
});
