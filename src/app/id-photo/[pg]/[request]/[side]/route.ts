import { ownerContext } from "@/lib/supabase/server";
import { ID_BUCKET, isIdPath } from "@/lib/ids";

/* Opens one ID photo for the signed-in owner. Storage itself checks that the file belongs to one of their
   PGs; for anyone else's file it answers "not found". The link it redirects to dies after a minute. */
export async function GET(_: Request, { params }: RouteContext<"/id-photo/[pg]/[request]/[side]">) {
  const { pg, request, side } = await params;
  const path = `${pg}/${request}/${side}`;
  const { db, user } = await ownerContext();
  const { data } = user && isIdPath(path) ? await db.storage.from(ID_BUCKET).createSignedUrl(path, 60) : { data: null };
  if (!data?.signedUrl) return new Response("This ID photo isn't here. It may have been deleted.", { status: 404 });
  return new Response(null, { status: 302, headers: { Location: data.signedUrl, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
