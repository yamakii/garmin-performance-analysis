import { usePageTitle } from "../hooks/usePageTitle";
import { NextLink, Prose } from "./parts";

/** An unknown address, one press away from a real page. */
export default function NotFound() {
  usePageTitle("ページが見つかりません");
  return (
    <>
      <h1 className="nx-headline">ページが見つかりません</h1>
      <Prose>
        アドレスが変わったか、削除された可能性があります。
        <NextLink to="/">ホームへ戻る</NextLink>
      </Prose>
    </>
  );
}
