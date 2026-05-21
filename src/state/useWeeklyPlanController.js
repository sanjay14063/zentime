import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { addDays, format, startOfWeek } from 'date-fns';
import { auth, db } from '../firebase/config';

const buildWeekDays = (rawPlans = []) => {
  const weekStartDate = startOfWeek(new Date(), { weekStartsOn: 1 });
  const weekStart = format(weekStartDate, 'yyyy-MM-dd');
  const byDate = new Map();

  rawPlans.forEach((day) => {
    const dateKey = day.date || day.id?.split?.('_')?.slice(-1)?.[0];
    if (dateKey) byDate.set(dateKey, { ...day, date: dateKey });
  });

  const dailyPlans = Array.from({ length: 7 }, (_, index) => {
    const dateStr = format(addDays(weekStartDate, index), 'yyyy-MM-dd');
    return (
      byDate.get(dateStr) || {
        date: dateStr,
        focusBlocks: [],
        cognitiveLoadScore: 0,
      }
    );
  });

  return {
    weekStart,
    dailyPlans,
    warnings: rawPlans.flatMap((day) => day.warnings || []),
  };
};

export const useWeeklyPlanController = () => {
  const [currentUser, setCurrentUser] = useState(null);
  const [weeklyPlan, setWeeklyPlan] = useState(() => buildWeekDays());
  const [loading, setLoading] = useState(true);

  useEffect(() => onAuthStateChanged(auth, setCurrentUser), []);

  useEffect(() => {
    if (!currentUser) {
      setWeeklyPlan(buildWeekDays());
      setLoading(false);
      return undefined;
    }

    const plansQuery = query(
      collection(db, 'daily_plans'),
      where('userId', '==', currentUser.uid)
    );

    return onSnapshot(plansQuery, (snapshot) => {
      const dailyPlans = snapshot.docs.map((docRef) => ({ id: docRef.id, ...docRef.data() }));
      setWeeklyPlan(buildWeekDays(dailyPlans));
      setLoading(false);
    });
  }, [currentUser]);

  return { weeklyPlan, loading };
};
