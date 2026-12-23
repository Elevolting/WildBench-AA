import {fixedRankingTarget,fixedMatrixTarget} from "./fixed-side-source-target";
import {rankGainInput,matrixGainInput,type GainInput} from "../../../shared/participant-gain-source";
import type {StudioRankingEditor} from "./_ranking/studio-ranking-editor";
import type {MatrixSession} from "./_matrix/studio-matrix-session";
export interface GainTarget {input:GainInput;current:()=>boolean}
export function rankingGainTarget(r:StudioRankingEditor):GainTarget{const t=fixedRankingTarget(r);return {input:rankGainInput(t.source,r.activeBoard.dataset),current:t.current};}
export function matrixGainTarget(s:MatrixSession):GainTarget{const t=fixedMatrixTarget(s);return {input:matrixGainInput(t.source,s.saved.draft),current:t.current};}
