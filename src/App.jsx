export default function App() {
  return (
    <main className="min-h-screen bg-sky-50 px-4 py-10 text-slate-950 sm:py-16">
      <div className="mx-auto max-w-3xl">
        <header className="mb-8">
          <p className="mb-3 text-sm font-bold uppercase tracking-[0.16em] text-teal-800">
            CookieJar
          </p>
          <h1 className="max-w-2xl text-3xl font-bold tracking-tight sm:text-4xl">
            Check a website before you choose.
          </h1>
          <p className="mt-4 max-w-2xl text-lg leading-7 text-slate-700">
            Request a fresh, pre-consent visit to the exact public page you submit.
            It does not use your browser or interact with consent controls.
          </p>
        </header>

        <section className="rounded-xl border border-sky-200 bg-white p-5 shadow-sm sm:p-7">
          <p className="text-sm leading-6 text-slate-700">
            Website checks are currently unavailable.
          </p>
        </section>
      </div>
    </main>
  )
}
