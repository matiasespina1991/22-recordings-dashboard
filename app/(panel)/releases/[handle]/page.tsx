import { ReleaseEditor } from "components/release-editor";

export const metadata = { title: "Audios del release" };

export default async function Page({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  return <ReleaseEditor handle={handle} />;
}
