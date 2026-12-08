import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useIntroContext } from '@/context/IntroContext';
import { EagleSkyIntro } from '@/components/home/EagleSkyIntro';
import { HeroSection } from '@/components/home/HeroSection';
import { PhilosophySection } from '@/components/home/PhilosophySection';
import { PillarsSection } from '@/components/home/PillarsSection';
import { ShowcaseSection } from '@/components/home/ShowcaseSection';
import { RemoteSection } from '@/components/home/RemoteSection';
import { EducationSection } from '@/components/home/EducationSection';
import { SurveySection } from '@/components/home/SurveySection';
import { AudiencesSection } from '@/components/home/AudiencesSection';
import { DownloadCtaSection } from '@/components/home/DownloadCtaSection';
import './HomePage.css';

export const HomePage: React.FC = () => {
  const location = useLocation();
  const { setIntroBlocking, siteEntered, setSiteEntered } = useIntroContext();

  const shouldStartWithIntro = !location.hash;
  const [introVisible, setIntroVisible] = useState(shouldStartWithIntro);
  const [introExiting, setIntroExiting] = useState(false);

  useEffect(() => {
    if (location.hash) {
      setIntroVisible(false);
      setIntroExiting(false);
      setIntroBlocking(false);
      setSiteEntered(true);
    } else if (introVisible && !introExiting) {
      setIntroBlocking(true);
      setSiteEntered(false);
    }
  }, [location.hash, introVisible, introExiting, setIntroBlocking, setSiteEntered]);

  const handleStartReveal = () => {
    setIntroExiting(true);
    setIntroBlocking(false);
    setSiteEntered(true);
  };

  const handleReverseReveal = () => {
    // Once the user has entered the main website, do not replay the eagle intro on scroll up
    // until the page is refreshed.
  };

  const handleCompleteReveal = () => {
    setIntroExiting(true);
    setIntroBlocking(false);
    setSiteEntered(true);
    setIntroVisible(false);
  };

  return (
    <div className="athena-home">
      {introVisible && (
        <EagleSkyIntro
          onStartReveal={handleStartReveal}
          onReverseReveal={handleReverseReveal}
          onCompleteReveal={handleCompleteReveal}
          isExiting={introExiting}
        />
      )}

      <div
        className={`athena-home-site eagle-animated ${siteEntered ? 'is-entered' : ''}`}
        aria-hidden={!siteEntered}
      >
        <HeroSection />
        <PhilosophySection />
        <PillarsSection />
        <ShowcaseSection />
        <RemoteSection />
        <EducationSection />
        <SurveySection />
        <AudiencesSection />
        <DownloadCtaSection />
      </div>
    </div>
  );
};
