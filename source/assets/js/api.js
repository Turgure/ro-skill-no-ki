const specURL = new URL("../api/v1/openapi.json", location.href);
async function showAPI() {
  const response = await fetch(specURL);
  if (!response.ok) throw new Error("Definition unavailable");
  const spec = await response.json();
  spec.servers = [{ url: new URL("./", specURL).href, description: "この環境の API v1" }];
  SwaggerUIBundle({
    spec, dom_id: "#swagger-ui", presets: [SwaggerUIBundle.presets.apis],
    validatorUrl: "none", queryConfigEnabled: false, supportedSubmitMethods: ["get"],
    docExpansion: "list", defaultModelsExpandDepth: -1,
    requestInterceptor(request) {
      const url = new URL(request.url, specURL);
      if (url.origin !== location.origin || !url.pathname.startsWith(new URL("./",specURL).pathname)) {
        throw new Error("この環境のAPIのみ取得できます");
      }
      return request;
    }
  });
}
showAPI().catch(() => {
  document.querySelector("#swagger-ui").textContent = "仕様を取得できませんでした。ページを再読み込みしてください。";
});
