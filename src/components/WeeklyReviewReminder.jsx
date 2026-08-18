import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { format } from 'date-fns';
import { db } from '../firebase/config';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  dismissWeeklyReviewNotice,
  isWeeklyReviewNoticeDismissed,
  resolveWeeklyReviewPeriod,
  selectCurrentWeekReview,
} from '../services/weeklyReview.js';

/**
 * Surfaces a one-time weekly review reminder when the calendar week has ended.
 */
const WeeklyReviewReminder = () => {
  const { user } = useAuth();
  const { show: showToast } = useToast();
  const navigate = useNavigate();
  const promptedRef = useRef(false);

  useEffect(() => {
    if (!user || promptedRef.current) return undefined;

    const { weekStart, weekEnd, weekStartKey } = resolveWeeklyReviewPeriod(new Date());
    const weekEnded = new Date() > weekEnd;

    if (!weekEnded || isWeeklyReviewNoticeDismissed(weekStartKey)) {
      return undefined;
    }

    let cancelled = false;

    (async () => {
      try {
        const snapshot = await getDocs(
          query(collection(db, 'weekly_reviews'), where('userId', '==', user.uid)),
        );
        if (cancelled) return;

        const reviews = snapshot.docs.map((doc) => doc.data());
        const saved = selectCurrentWeekReview(reviews, weekStart, weekEnd);

        if (!saved && !promptedRef.current) {
          promptedRef.current = true;
          showToast('Your week is complete — finish your weekly review.', {
            duration: 6000,
            action: {
              label: 'Open review',
              onClick: () => navigate('/review'),
            },
          });
          dismissWeeklyReviewNotice(weekStartKey);
        }
      } catch (error) {
        console.error('Weekly review reminder failed:', error);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, showToast, navigate]);

  // Keep week key fresh when the date rolls over.
  useEffect(() => {
    const interval = window.setInterval(() => {
      format(new Date(), 'yyyy-MM-dd');
    }, 60_000);
    return () => window.clearInterval(interval);
  }, []);

  return null;
};

export default WeeklyReviewReminder;
