'use client'

import { useRouter } from 'next/navigation'

export default function CtaSection(): JSX.Element {
  const router = useRouter()

  return (
    <section className="bg-[#0d1b2e] py-20 px-12 text-center">
      <div className="max-w-2xl mx-auto">
        <h2 className="font-heading text-4xl font-bold text-white leading-tight mb-4">
          Envie de tester le <br />
          <span className="text-amber-light">démonstrateur</span>&nbsp;?
        </h2>

        <p className="text-lg text-white/60 mx-auto mb-8 leading-relaxed">
          Créez un compte pour essayer l&apos;inscription, la 2FA et la gestion
          d&apos;équipe.
        </p>

        <div className="flex gap-4 justify-center flex-wrap">
          <button
            onClick={() => router.push('/register')}
            className="px-9 py-4 bg-amber text-white rounded-xl font-heading text-base font-semibold hover:bg-amber-light transition-colors cursor-pointer"
          >
            Créer un compte
          </button>
        </div>
      </div>
    </section>
  )
}
