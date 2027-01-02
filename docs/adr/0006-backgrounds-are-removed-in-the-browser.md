# Photo backgrounds are removed in the browser

Photos people add are cut out on their own device with IS-Net (8-bit, Apache 2.0) at 640 px, not with the better BiRefNet tool that made the built-in cards. On 19 test photos IS-Net gave 10 clean cut-outs and BiRefNet lite 16, but BiRefNet needed over 2 GB of memory in the browser, and running it elsewhere needs a server the app does not have. The browser route costs nothing and the photo never leaves the device.

## Consequences

- The first use downloads 47.7 MB, so the app asks before it. Later photos are cut out automatically.
- About one photo in five fails, and the app's own check caught only half of those, so the original photo must always be one tap away.
- No real phone or iPad has been tested. This ships after the editing release, once it has run on a real iPad.
- The cut-out is stored apart from its background colour so the colour can change later. That outgrows localStorage, and will replace the inline flat JPEG described in ADR 0003 when it is built.
- If quality becomes a problem once there is a server, Cloudflare Images offers hosted BiRefNet.
