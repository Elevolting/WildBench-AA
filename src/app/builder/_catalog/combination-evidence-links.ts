import type { ModelCategory } from "../../../shared/catalog/catalog-entities";
import type { ModelPreset } from "../../../shared/catalog/model-preset-entries";
import { combinationObservationsForCard, fixedCombinationObservation, PUBLIC_COMBINATION_CARDS } from "../../../shared/catalog/public-combination-observations";

export interface CombinationEvidenceLink {
  view:"objects"|"evaluations";
  section:string;
  parent:ModelPreset;
  variantId:string;
  label:string;
}

// An exact linked variant is not its family/base or the last tab opened by the user.
// Ambiguity is not resolved by picking the first matching category, name, or ID.
function exactMember(id:string,sections:readonly ModelCategory[]):CombinationEvidenceLink|undefined {
  const found:CombinationEvidenceLink[]=[];
  for(const section of sections){
    if(section.id!=="harness" && section.id!=="language")continue;
    for(const parent of section.models){
      if(parent.id===id && (!parent.family || parent.family.base?.id===id)){
        found.push({view:"objects",section:section.id,parent,variantId:"",label:parent.name});
      }
      for(const variant of parent.family?.variants??[])if(variant.id===id){
        found.push({view:"objects",section:section.id,parent,variantId:variant.id,label:variant.name});
      }
    }
  }
  return found.length===1?found[0]:undefined;
}

export function combinationEvidenceLinks(section:string,shownId:string,objects:readonly ModelCategory[]):CombinationEvidenceLink[] {
  if(section==="public-combination"){
    const record=fixedCombinationObservation(shownId);
    return (record?.componentIds??[]).flatMap(id=>{const member=exactMember(id,objects);return member?[member]:[]});
  }
  if(section!=="language" && section!=="harness")return [];
  const refs=combinationObservationsForCard({id:shownId}).filter(r=>fixedCombinationObservation(r.id));
  if(!refs.length || exactMember(shownId,objects)?.section!==section)return [];
  return refs.flatMap(r=>{
    const parent=PUBLIC_COMBINATION_CARDS.find(c=>c.id===r.id);
    return parent?[{view:"evaluations",section:"public-combination",parent,variantId:"",label:parent.name}]:[];
  });
}
