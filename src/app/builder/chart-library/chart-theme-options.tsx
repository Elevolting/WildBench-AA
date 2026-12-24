export function ChartThemeOptions({ custom }: { custom: boolean }) {
  return <>
    {custom && <option value="custom">已用自定样式</option>}
    <option value="aa">AA 经典白</option>
    <option value="dark">极客暗黑</option>
    <option value="warm">暖纸编辑</option>
    <option value="academic">学术极简</option>
  </>;
}
