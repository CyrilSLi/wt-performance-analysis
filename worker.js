export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        const filename = url.pathname.split("/").pop();
        if (filename.startsWith("data-") && filename.endsWith(".js")) {
            const headers = new Headers();
            const object = await env.MY_BUCKET.get(filename + ".br");
            object.writeHttpMetadata(headers);
            headers.set("Content-Encoding", "br");
            headers.set("Content-Type", "application/javascript; charset=utf-8");
            headers.set("etag", object.httpEtag);
            headers.set("Access-Control-Allow-Origin", "*");
            headers.set("Vary", "Accept-Encoding");
            return new Response(object.body, {
                headers,
                encodeBody: "manual"
            });
        }

        return new Response("File Not Found", { status: 404 });
    }
};