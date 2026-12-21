import Workspace from "./Workspace";

export const dynamic = "force-dynamic";

export default function Page() {
  return <Workspace local={!process.env.ANTHROPIC_API_KEY?.trim()} />;
}
