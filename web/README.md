# TokenFlow web deployment

[Vercel dashboard](https://tokenflow-delta.vercel.app/dashboard) builds from the `web/` directory of [dadiengalfred/tokenflow](https://github.com/dadiengalfred/tokenflow). Push to `main` for production. Check the Vercel status on the commit and confirm the production deployment references that SHA.

To check the hosted experience locally, use Node 26 in this directory and run

```sh
npm ci --ignore-scripts
npm run build
npm start -- --hostname 127.0.0.1 --port 3068
```

Open [the local preview](http://127.0.0.1:3068/dashboard). The first message downloads about 491 MB of model data. Ask Qwen to remember a color, then ask for it in your next message. Refresh to check history. Start a new chat, stop a long reply, and switch back to the original conversation. Select **View replay** to inspect a recorded receipt.

Keep signing keys, databases, provider credentials and local model files out of Vercel. Browser chat runs on the visitor’s device. For supervised testnet sessions see the [project guide](../README.md).
