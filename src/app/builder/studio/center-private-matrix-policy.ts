import {isIntervalMatrixWorkText} from "../../../shared/matrix-interval-work";
import {isTimelineMatrixWorkText} from "../../../shared/matrix-timeline-work";
import {isLinkedMatrixWorkText} from "../../../shared/matrix-linked-work";
import {isCalibrationMatrixWorkText} from "../../../shared/matrix-calibration-work";
import {isPersonalityMatrixWorkText} from "../../../shared/matrix-personality-work";
import {isBenchmarkEditionMatrixWorkText} from "../../../shared/matrix-benchmark-edition-work";
import {isRawMetricMatrixWorkText} from "../../../shared/matrix-raw-metric-work";
import {isQuarterMatrixWorkText} from "../../../shared/matrix-quarter-work";
import {isPairedMatrixWorkText} from "../../../shared/matrix-paired-work";

/** An additional client boundary even if a stale or erroneous ordinary response
 * includes a private body. Ordinary work actions must not open or export it. */
export function isCenterPrivateMatrixText(text:unknown):boolean{
  return [isIntervalMatrixWorkText,isTimelineMatrixWorkText,isLinkedMatrixWorkText,
    isCalibrationMatrixWorkText,isPairedMatrixWorkText,isQuarterMatrixWorkText,isRawMetricMatrixWorkText,isBenchmarkEditionMatrixWorkText,isPersonalityMatrixWorkText].some(check=>check(text));
}
export const centerPrivateMatrixNotice="这是受保护原值作品。请从原工作库使用对应的明确入口；普通打开、复制及便携 JSON 不读取私有原值。";
