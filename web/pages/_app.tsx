import Head from 'next/head'
import './style.css'

export default function App({ Component, pageProps }: any) {
  return (
    <>
      <Head>
        <title>TokenFlow · Live Metered Inference Dashboard</title>
        <link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48 64x64 128x128 256x256" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <meta name="color-scheme" content="dark" />
        <meta name="theme-color" content="#08090a" />
      </Head>
      <Component {...pageProps} />
    </>
  )
}
