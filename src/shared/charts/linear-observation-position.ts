/** Linear quantitative position shared by marks and tick scales. The normal
 * chart codec checks finite |value| ≤ 1e15. A constant domain has one midpoint. */
export function observationPosition(value:number, low:number, high:number, reversed:boolean):number {
  if(low===high)return .5;
  return reversed?(high-value)/(high-low):(value-low)/(high-low);
}
