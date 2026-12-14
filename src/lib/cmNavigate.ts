/**
 * 명령어 훈련(/cm) 안에서 화면을 옮긴다 (/cm#/…).
 * 주소창의 #만 바꾸면 Next.js 라우터가 그 기록을 몰라서, 다른 메뉴에 갔다가 "뒤로"를 누를 때 화면이 안 돌아온다.
 * 그래서 Next.js가 지켜보는 history.pushState로 옮기고 CM에는 hashchange로 알린다.
 */
export function cmNavigate(hash: string) {
  if (hash === window.location.hash) return;
  window.history.pushState(null, "", hash);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}
