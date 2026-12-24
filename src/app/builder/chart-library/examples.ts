import { chartExamples as existingExamples, type ChartExample } from "../../../shared/catalog/charts/chart-examples";
import { comparisonExamples } from "./comparison-examples";
import { personalityExamples } from "./personality-examples";
import { benchmarkEditionExample } from "./benchmark-edition-example";

import { bandLineExample } from "./band-line-example";
import { areaBubbleExample } from "./area-bubble-example";
import { bulletExample } from "./bullet-example";
import { histogramExample } from "./histogram-example";

export const chartExamples: ChartExample[] = [...existingExamples, ...comparisonExamples, ...personalityExamples, benchmarkEditionExample, histogramExample, bulletExample, areaBubbleExample, bandLineExample];
