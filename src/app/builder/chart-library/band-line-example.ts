import type { ChartExample } from "../../../shared/catalog/charts/chart-examples";
export const bandLineExample: ChartExample = {
  id:"template-band-line", spec:{
    kind:"band-line", title:"质量随轮次变化", description:"单一轨迹的中值与原始上下界，保留缺测和显式断开，可改为自己的观测。",
    source:"合成观测 · 可编辑示例", referenceUrl:"#",
    x:{label:"轮次",format:"number",scale:"linear",better:"higher",reversed:false},
    measure:{label:"质量",unit:"分",format:"number",scale:"linear",better:"higher",reversed:false},
    rows:[
      {id:"round-a",name:"第 1 轮",provider:"合成",x:1,low:0,value:3,high:5},
      {id:"round-b",name:"第 2 轮",provider:"合成",x:2,low:2,value:4,high:7},
      {id:"round-c",name:"第 3 轮",provider:"合成",x:3,low:null,value:null,high:null},
      {id:"round-d",name:"第 4 轮",provider:"合成",x:4,low:3,value:5,high:6},
      {id:"round-e",name:"第 5 轮",provider:"合成",x:5,low:5,value:7,high:9},
    ],
  },
};
