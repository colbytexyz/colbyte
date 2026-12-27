import Link from "next/link";
import { PlainTop, Rails } from "@/components/site/Bits";

export const metadata = { title: "Not found", robots: { index: false } };
export default function NotFound() {
  return <Rails><PlainTop eyebrow="404" a="No machine" b="at this address." text="The page does not exist, or it has moved."><div className="row"><Link className="btn" href="/">To the first page</Link></div></PlainTop></Rails>;
}
