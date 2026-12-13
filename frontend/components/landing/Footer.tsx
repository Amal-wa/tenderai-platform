export default function Footer(): JSX.Element {
  const currentYear = new Date().getFullYear()

  return (
    <footer className="bg-[#0d1b2e] px-12 py-16 border-t border-white/10">
      <div className="max-w-7xl mx-auto">
        {/* 2-Column Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-12 mb-12">
          {/* Column 1: Brand */}
          <div>
            <div className="font-heading text-lg font-bold text-white mb-3">
              Tender<span className="text-amber">AI</span>
            </div>
            <p className="text-xs text-white/40 mb-4 leading-relaxed">
              Démonstrateur de gestion sécurisée des appels d&apos;offres.
            </p>
            <p className="text-xs text-white/30">
              Projet académique — Sup&apos;Com · {currentYear}
            </p>
          </div>

          {/* Column 2: Projet */}
          <div>
            <h4 className="text-xs font-semibold text-white uppercase tracking-widest mb-4">
              Projet
            </h4>
            <ul className="space-y-2.5">
              <li>
                <a
                  href="#features"
                  className="text-xs text-white/40 hover:text-white/70 transition-colors"
                >
                  Fonctionnalités
                </a>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Divider */}
        <div className="border-t border-white/10 pt-8">
          <p className="text-center text-xs text-white/30">
            Projet académique — Sup&apos;Com. Fabriqué avec ❤️ en Tunisie.
          </p>
        </div>
      </div>
    </footer>
  )
}
