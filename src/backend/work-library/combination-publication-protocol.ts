import type {Snapshot} from "./store";
import type {JsonObject} from "../../shared/document-json";
import {projectCombinationRanking,decodeCombinationRanking,combinationRankingBody,type CombinationRankingPublication} from "../../shared/participant-ranking-publication";
import {projectCombinationMatrix,decodeCombinationMatrix,combinationMatrixBody,frozenCombinationMatrixMatchesSource,type CombinationMatrixPublication} from "../../shared/participant-matrix-publication";
import {nativeIssue as invalid} from "./native-visible-row";

export interface EditionProtocol<T>{
  kind:"ranking"|"matrix";schema:5|6;where:string;project(source:Snapshot,include:boolean):T;decode(wire:string):T;canonical(s:T):string;matches?(source:Snapshot,include:boolean,wire:string):boolean;
}
export const rankingProtocol:EditionProtocol<CombinationRankingPublication>={
  kind:"ranking",schema:5,where:"json_extract(body,'$.schema')=5 AND json_extract(body,'$.kind')='ranking'",
  project:(source,include)=>projectCombinationRanking(source.body as JsonObject,include),decode:decodeCombinationRanking,canonical:combinationRankingBody,
};
export const matrixProtocol:EditionProtocol<CombinationMatrixPublication>={
  kind:"matrix",schema:6,where:"json_extract(body,'$.schema')=6 AND json_extract(body,'$.kind')='matrix'",
  project:(source,include)=>source.body.kind==="matrix"&&typeof source.body.document==="string"?projectCombinationMatrix(source.body.document,include):invalid(),
  decode:decodeCombinationMatrix,canonical:combinationMatrixBody,
  matches:(source,include,wire)=>source.body.kind==="matrix"&&typeof source.body.document==="string"&&frozenCombinationMatrixMatchesSource(source.body.document,wire,include),
};
