// 操作してから画面が表示し終わるまでの時間を測る(受け入れ 6)
//
// 使い方: Chrome で商品一覧を開き、F12 の「Console」に、このファイルの中身をすべて貼り付けて Enter。
//   貼り付けた直後に、このページを読み込んだときの時間を表示する。
//   そのあとは、クリックや入力をするたびに、約2秒後に時間を表示する。
//   ページを再読み込みすると消えるので、もう一度貼り付ける。
//
// 測る時間: 操作した瞬間から、画面の最後の変化が描かれるまで。
//   「読み込み中」の表示や、処理中で押せないボタンがある間は、終わったとみなさない。
//   約2秒の「変化がないことを待つ時間」は、結果に含めない。
(() => {
  window.__stopMeasure?.();

  const QUIET_MS = 2000;
  const visible = (el) => el.getClientRects().length > 0;
  const rowCount = () => [...document.querySelectorAll("tbody tr")].filter(visible).length;
  const busy = () =>
    [...document.querySelectorAll("button:disabled")].some(visible) ||
    [...document.querySelectorAll("p")].some((p) => visible(p) && p.textContent === "読み込み中…");

  const navigation = performance.getEntriesByType("navigation")[0];
  if (navigation?.loadEventEnd) {
    console.log(
      `[読み込み] このページの読み込み完了まで ${(navigation.loadEventEnd / 1000).toFixed(2)} 秒(表示中の行: ${rowCount()})`,
    );
  }

  let current;

  const finish = () => {
    if (!current) return;
    if (busy()) {
      current.timer = setTimeout(finish, QUIET_MS);
      return;
    }
    const { label, start, last } = current;
    current = undefined;
    console.log(
      last === undefined
        ? `[${label}] 画面の変化はありませんでした`
        : `[${label}] ${((last - start) / 1000).toFixed(2)} 秒(表示中の行: ${rowCount()})`,
    );
  };

  const wait = () => {
    clearTimeout(current.timer);
    current.timer = setTimeout(finish, QUIET_MS);
  };

  const begin = (label, start) => {
    if (current) clearTimeout(current.timer);
    current = { label, start, last: undefined };
    wait();
  };

  const observer = new MutationObserver(() => {
    const target = current;
    if (!target) return;
    // 次の描画が終わった時点を、表示し終わった時刻にする
    requestAnimationFrame(() =>
      setTimeout(() => {
        if (current !== target) return;
        target.last = performance.now();
        wait();
      }, 0),
    );
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });

  const onClick = (e) => {
    const el = e.target.closest("a, button, input[type=checkbox], input[type=radio], label");
    if (el) begin(`クリック: ${el.textContent.trim().slice(0, 20) || el.type || el.tagName}`, e.timeStamp);
  };
  const onInput = (e) => {
    if (e.target.type !== "checkbox" && e.target.type !== "radio") {
      begin(`入力: ${e.target.value}`, e.timeStamp);
    }
  };
  document.addEventListener("click", onClick, true);
  document.addEventListener("input", onInput, true);

  window.__stopMeasure = () => {
    observer.disconnect();
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("input", onInput, true);
    if (current) clearTimeout(current.timer);
    current = undefined;
  };
  console.log("計測を始めました。操作してから、約2秒待ってください。");

  // 画面の描画が抑えられていると、時間が長く出る。2回分の描画にかかる時間で確かめる
  requestAnimationFrame(() => {
    const first = performance.now();
    requestAnimationFrame(() => {
      const interval = performance.now() - first;
      if (interval > 100) {
        console.warn(
          `画面の描画が遅くなっています(描画の間隔: 約${Math.round(interval)}ミリ秒)。このままだと時間が長く出ます。Chrome のウィンドウを前面に表示してから、貼り付け直してください。`,
        );
      }
    });
  });
})();
