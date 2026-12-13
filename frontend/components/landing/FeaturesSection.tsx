'use client'

import { useEffect, useRef } from 'react'
import { motion } from 'framer-motion'
import {
  ScrollText,
  ShieldCheck,
  Upload,
  LayoutDashboard,
  Lock,
  Users,
} from 'lucide-react'

interface HighlightCardProps {
  icon: React.ReactNode
  title: string
  description: string
  iconBg: string
  index: number
}

function HighlightCard({ icon, title, description, iconBg, index }: HighlightCardProps) {
  return (
    <motion.div
      whileInView={{ opacity: 1, y: 0 }}
      initial={{ opacity: 0, y: 20 }}
      viewport={{ once: true }}
      transition={{ delay: index * 0.1 }}
      className="group bg-white rounded-2xl p-8 border border-cream-border hover:border-amber/40 hover:shadow-[0_8px_32px_rgba(196,150,42,0.10)] transition-all duration-300 relative overflow-hidden"
    >
      {/* Amber top bar on hover */}
      <div className="absolute top-0 left-0 right-0 h-0.5 bg-amber scale-x-0 group-hover:scale-x-100 transition-transform duration-300 origin-left" />
      {/* Icon */}
      <div className={`w-11 h-11 rounded-xl flex items-center justify-center mb-5 ${iconBg}`}>
        {icon}
      </div>
      {/* Title + desc */}
      <h3 className="text-base font-semibold text-navy mb-2">{title}</h3>
      <p className="text-sm text-muted leading-relaxed">{description}</p>
    </motion.div>
  )
}

interface SecondaryCardProps {
  icon: React.ReactNode
  title: string
  description: string
  iconBg: string
}

function SecondaryCard({ icon, title, description, iconBg }: SecondaryCardProps) {
  return (
    <div className="bg-white rounded-xl p-6 border border-cream-border hover:shadow-md transition-all duration-200 flex items-start gap-4">
      <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${iconBg}`}>
        {icon}
      </div>
      <div>
        <h3 className="text-sm font-semibold text-navy mb-1">{title}</h3>
        <p className="text-xs text-muted leading-relaxed">{description}</p>
      </div>
    </div>
  )
}

export default function FeaturesSection(): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('visible')
          }
        })
      },
      { threshold: 0.1 }
    )

    const reveals = ref.current?.querySelectorAll('.reveal')
    reveals?.forEach((el) => observer.observe(el))

    return () => observer.disconnect()
  }, [])

  return (
    <section ref={ref} id="features" className="bg-cream py-24 px-6">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="text-center mb-16">
          <p className="text-xs font-bold text-amber uppercase tracking-[0.14em] mb-3">
            LA PLATEFORME
          </p>
          <h2 className="text-4xl lg:text-5xl font-bold text-navy tracking-tight leading-[1.15]">
            Ce qui est déjà<br />implémenté
          </h2>
        </div>

        {/* Part A — 3 highlight cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-5">
          <HighlightCard
            index={0}
            icon={<Lock className="w-5 h-5 text-amber" />}
            title="Authentification renforcée"
            description="JWT signés en EdDSA (Ed25519), 2FA TOTP avec codes de secours, mots de passe hachés avec Argon2."
            iconBg="bg-amber/10"
          />
          <HighlightCard
            index={1}
            icon={<ShieldCheck className="w-5 h-5 text-emerald-600" />}
            title="Isolation par organisation"
            description="Row-Level Security PostgreSQL : chaque organisation ne voit que ses propres données."
            iconBg="bg-emerald-100"
          />
          <HighlightCard
            index={2}
            icon={<ScrollText className="w-5 h-5 text-amber" />}
            title="Journal d'audit chaîné"
            description="Les actions sensibles sont journalisées et chaînées par hash SHA-256."
            iconBg="bg-amber/10"
          />
        </div>

        {/* Part B — 3 secondary cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <SecondaryCard
            icon={<LayoutDashboard className="w-4 h-4 text-navy" />}
            title="Tableaux de bord"
            description="Une vue administrateur et une vue utilisateur pour chaque organisation."
            iconBg="bg-navy/10"
          />
          <SecondaryCard
            icon={<Upload className="w-4 h-4 text-amber" />}
            title="Dépôt de documents"
            description="Stockage des documents dans MinIO (compatible S3), rangés par organisation."
            iconBg="bg-amber-muted"
          />
          <SecondaryCard
            icon={<Users className="w-4 h-4 text-emerald-600" />}
            title="Gestion d'équipe"
            description="Invitations par e-mail, rôles et permissions (RBAC), révocation des sessions et des clés API."
            iconBg="bg-emerald-50"
          />
        </div>
      </div>

      <style jsx>{`
        @keyframes reveal {
          from {
            opacity: 0;
            transform: translateY(1.5rem);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        .reveal {
          opacity: 0;
          animation: reveal 0.6s ease forwards;
        }

        .reveal.visible {
          animation-play-state: running;
        }

        .reveal-delay-0 {
          animation-delay: 0s;
        }

        .reveal-delay-1 {
          animation-delay: 0.1s;
        }

        .reveal-delay-2 {
          animation-delay: 0.2s;
        }
      `}</style>
    </section>
  )
}
