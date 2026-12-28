import { QuartzTransformerPlugin } from "./quartz/plugins/types"

// ```interactive 코드 블록에 적은 HTML을 글 안에서 움직이는 자료로 보여준다.

// 자료가 자기 높이를 글에 알려 준다.
// 높이를 모두 펼쳐 보여주므로 스크롤바는 필요 없다. 스크롤바가 있으면 그 폭만큼 높이를 잘못 잰다.
const REPORT_HEIGHT = `<style>html { overflow: hidden; }</style>
<script>
{
  let width, height; // 폭이 그대로면 줄어든 높이는 알리지 않는다. 조작할 때마다 글이 다시 배치되면 끊긴다.
  const report = () => {
    if (width !== innerWidth) { width = innerWidth; height = 0; }
    const now = Math.ceil(document.documentElement.getBoundingClientRect().height);
    if (now > height) parent.postMessage({ interactiveHeight: height = now }, "*");
  };
  report();
  new ResizeObserver(report).observe(document.documentElement);
}
</script>`

const SET_HEIGHT = `
window.addEventListener("message", (event) => {
  const height = event.data?.interactiveHeight
  if (typeof height !== "number") return
  for (const frame of document.querySelectorAll("iframe.interactive-block"))
    if (frame.contentWindow === event.source) frame.style.height = height + "px"
})`

const escape = (html: string) => html.replaceAll("&", "&amp;").replaceAll('"', "&quot;")

function replaceBlocks(node: any) {
  if (node.type === "code" && node.lang === "interactive") {
    node.type = "html"
    node.value =
      `<iframe class="interactive-block" sandbox="allow-scripts" ` +
      `style="width: 100%; height: 400px; border: 0; display: block;" ` +
      `srcdoc="${escape(node.value + REPORT_HEIGHT)}"></iframe>`
  }
  node.children?.forEach(replaceBlocks)
}

export const InteractiveBlock: QuartzTransformerPlugin = () => ({
  name: "InteractiveBlock",
  markdownPlugins: () => [() => replaceBlocks],
  externalResources: () => ({
    js: [{ contentType: "inline", loadTime: "beforeDOMReady", script: SET_HEIGHT }],
  }),
})
