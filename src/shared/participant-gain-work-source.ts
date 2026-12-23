import {fixedRankingSource,fixedMatrixSource} from "./participant-fixed-source";
import type {FixedPin} from "./participant-fixed-side";
import {rankGainInput,matrixGainInput} from "./participant-gain-source";
import {readDataset} from "./ranking";
import {readMatrixFile} from "./matrix-document";
/** Decode the exact saved revision. A pointer, name, citation or user-entered level never verifies an assay. */
export function gainWorkSource(pin:FixedPin,body:Record<string,unknown>){
  if(body.id!==pin.id)throw new TypeError("原作品标识不符。");
  if(pin.kind==="ranking"){
    if(body.kind!==undefined)throw new TypeError("原作品不是此榜单。");
    const rank=readDataset(JSON.stringify(body.dataset));return rankGainInput(fixedRankingSource(rank,pin),rank);
  }
  if(body.kind!=="matrix"||typeof body.document!=="string")throw new TypeError("原作品不是此矩阵。");
  const m=readMatrixFile(body.document);if(m.gainOrigin||m.fixedSideOrigin)throw new TypeError("既有派生矩阵不是新的实际测量来源。");
  return matrixGainInput(fixedMatrixSource(m,pin),m);
}
