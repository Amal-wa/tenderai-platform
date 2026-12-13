import Navbar from '@/components/landing/Navbar'
import HeroSection from '@/components/landing/HeroSection'
import AcademicNotice from '@/components/landing/AcademicNotice'
import FeaturesSection from '@/components/landing/FeaturesSection'
import HowItWorks from '@/components/landing/HowItWorks'
import PricingSection from '@/components/landing/PricingSection'
import CtaSection from '@/components/landing/CtaSection'
import Footer from '@/components/landing/Footer'

export default function HomePage(): JSX.Element {
  return (
    <>
      <Navbar />
      <main className="pt-16">
        <HeroSection />
        <AcademicNotice />
        <FeaturesSection />
        <HowItWorks />
        <PricingSection />
        <CtaSection />
        <Footer />
      </main>
    </>
  )
}
