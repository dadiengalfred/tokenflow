# TokenFlow web deployment

[Vercel dashboard](https://tokenflow-delta.vercel.app/dashboard) builds from the `web/` directory of [dadiengalfred/tokenflow](https://github.com/dadiengalfred/tokenflow). Push to `main` for production. Check the Vercel status on the commit and confirm the production deployment references that SHA.

To check the hosted experience locally, use Node 26 in this directory and run

```sh
npm ci --ignore-scripts
npm run build
npm start -- --hostname 127.0.0.1 --port 3068
```

For cloud chat set `NVIDIA_API_KEY` in the server environment before starting Next.js. In Vercel use a sensitive Production variable. Keep it out of source control and client bundles. The hosted API accepts requests from the production site. For local testing open [the local preview](http://127.0.0.1:3068/dashboard).

The default Nemotron 3 Ultra chat sends recent turns to NVIDIA. Each request has a 512 token output limit. The server limits requests to six per IP and twenty total per minute per instance, with at most three concurrent requests per instance. These limits cannot guarantee a global quota. Monitor usage at the provider.

Check that the four cards fill the composer without sending. Ask Nemotron to remember a color, then ask for it in your next message. Refresh to check history. Start a new chat, stop a long reply, and switch back to the original conversation. Qwen is optional and downloads about 491 MB on first use.

Keep signing keys, databases and local model files out of Vercel. For supervised testnet sessions see the [project guide](../README.md).
