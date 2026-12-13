export default function AcademicNotice(): JSX.Element {
  return (
    <div className="bg-white border-y border-cream-border py-6 px-6">
      <p className="max-w-3xl mx-auto text-center text-sm text-muted">
        <span className="font-semibold text-navy">Projet académique — Sup&apos;Com.</span>{' '}
        Démonstrateur réalisé dans un cadre pédagogique : ce n&apos;est pas un produit commercial,
        et il n&apos;a ni clients ni certification.
      </p>
    </div>
  )
}
