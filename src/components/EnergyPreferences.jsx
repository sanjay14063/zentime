import React, { useState, useEffect } from 'react';
import { db, auth } from '../firebase/config';
import { collection, query, where, orderBy, onSnapshot, addDoc, updateDoc, deleteDoc, doc } from 'firebase/firestore';
import { useDialog } from '../contexts/DialogContext';
import GlideSelect from './GlideSelect';
import './EnergyPreferences.css';

const daysOfWeek = [
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'
];

const EnergyPreferences = () => {
  const [currentUser, setCurrentUser] = useState(null);
  const [energyWindows, setEnergyWindows] = useState([]);
  const [selectedDay, setSelectedDay] = useState(daysOfWeek[0]);
  const [selectedType, setSelectedType] = useState('high_focus');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('12:00');
  const [editingWindow, setEditingWindow] = useState(null);
  const [error, setError] = useState('');
  const { confirm } = useDialog();

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged(user => {
      setCurrentUser(user);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (currentUser) {
      const q = query(
        collection(db, 'energy_patterns'),
        where('userId', '==', currentUser.uid),
        orderBy('dayOfWeek'),
        orderBy('startTime')
      );
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const fetchedWindows = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));
        setEnergyWindows(fetchedWindows);
      });
      return () => unsubscribe();
    } else {
      setEnergyWindows([]);
    }
  }, [currentUser]);

  const validateTime = (time) => /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/.test(time);

  const handleAddOrUpdateWindow = async (e) => {
    e.preventDefault();
    setError('');

    if (!validateTime(startTime) || !validateTime(endTime)) {
      setError('Invalid time format. Please use HH:MM (e.g., 09:00).');
      return;
    }

    if (!currentUser) {
      setError('You must be logged in to save preferences.');
      return;
    }

    const newWindow = {
      userId: currentUser.uid,
      dayOfWeek: selectedDay,
      type: selectedType,
      startTime,
      endTime,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    try {
      if (editingWindow) {
        const windowRef = doc(db, 'energy_patterns', editingWindow.id);
        await updateDoc(windowRef, { ...newWindow, updatedAt: new Date().toISOString() });
        setEditingWindow(null);
      } else {
        await addDoc(collection(db, 'energy_patterns'), newWindow);
      }
      // Reset form fields
      setSelectedDay(daysOfWeek[0]);
      setSelectedType('high_focus');
      setStartTime('09:00');
      setEndTime('12:00');
    } catch (err) {
      console.error("Error saving energy window: ", err);
      setError('Failed to save energy window.');
    }
  };

  const handleEditClick = (window) => {
    setEditingWindow(window);
    setSelectedDay(window.dayOfWeek);
    setSelectedType(window.type);
    setStartTime(window.startTime);
    setEndTime(window.endTime);
  };

  const handleDeleteWindow = async (windowId) => {
    if (!currentUser) return;
    const confirmed = await confirm({
      title: 'Delete energy window?',
      message: 'Are you sure you want to delete this energy window?',
      confirmLabel: 'Delete window',
    });
    if (!confirmed) return;

    try {
      await deleteDoc(doc(db, 'energy_patterns', windowId));
    } catch (err) {
      console.error("Error deleting energy window: ", err);
      setError('Failed to delete energy window.');
    }
  };

  const clearForm = () => {
    setEditingWindow(null);
    setSelectedDay(daysOfWeek[0]);
    setSelectedType('high_focus');
    setStartTime('09:00');
    setEndTime('12:00');
    setError('');
  };

  return (
    <div className="energy-preferences-container p-6 bg-white dark:bg-gray-800 rounded-lg shadow-md">
      <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-6">
        Energy & Focus Windows
      </h2>

      <form onSubmit={handleAddOrUpdateWindow} className="mb-8 p-4 border border-gray-200 dark:border-gray-700 rounded-lg">
        <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-100 mb-4">
          {editingWindow ? 'Edit Energy Window' : 'Add New Energy Window'}
        </h3>
        {error && <p className="text-red-500 text-sm mb-4">{error}</p>}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
          <div>
            <label htmlFor="dayOfWeek" className="block text-sm font-medium text-gray-700 dark:text-gray-300">Day of Week</label>
            <GlideSelect
              id="dayOfWeek"
              className="mt-1"
              fullWidth
              ariaLabel="Day of week"
              value={selectedDay}
              options={daysOfWeek.map((day) => ({
                value: day,
                label: day.charAt(0).toUpperCase() + day.slice(1),
              }))}
              onChange={(next) => setSelectedDay(next)}
              rememberPosition
            />
          </div>

          <div>
            <label htmlFor="type" className="block text-sm font-medium text-gray-700 dark:text-gray-300">Type</label>
            <GlideSelect
              id="type"
              className="mt-1"
              fullWidth
              ariaLabel="Energy window type"
              value={selectedType}
              options={[
                { value: 'high_focus', label: 'High Focus' },
                { value: 'low_energy', label: 'Low Energy' },
              ]}
              onChange={(next) => setSelectedType(next)}
              rememberPosition
            />
          </div>

          <div>
            <label htmlFor="startTime" className="block text-sm font-medium text-gray-700 dark:text-gray-300">Start Time</label>
            <input
              type="time"
              id="startTime"
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              required
            />
          </div>

          <div>
            <label htmlFor="endTime" className="block text-sm font-medium text-gray-700 dark:text-gray-300">End Time</label>
            <input
              type="time"
              id="endTime"
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="flex justify-end space-x-2">
          {editingWindow && (
            <button
              type="button"
              onClick={clearForm}
              className="px-4 py-2 border border-gray-300 rounded-md shadow-sm text-sm font-medium text-gray-700 bg-white hover:bg-gray-50 dark:bg-gray-600 dark:text-white dark:hover:bg-gray-500"
            >
              Cancel Edit
            </button>
          )}
          <button
            type="submit"
            className="px-4 py-2 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500"
          >
            {editingWindow ? 'Update Window' : 'Add Window'}
          </button>
        </div>
      </form>

      <div className="current-windows-list">
        <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-100 mb-4">Your Defined Energy Windows</h3>
        {energyWindows.length === 0 ? (
          <p className="text-gray-600 dark:text-gray-400">No energy windows defined yet.</p>
        ) : (
          <ul className="space-y-3">
            {energyWindows.map(window => (
              <li key={window.id} className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-700 rounded-md shadow-sm">
                <div>
                  <p className="font-medium text-gray-900 dark:text-white">{window.dayOfWeek.charAt(0).toUpperCase() + window.dayOfWeek.slice(1)}: {window.startTime} - {window.endTime}</p>
                  <span className={`text-xs px-2 py-1 rounded-full ${window.type === 'high_focus' ? 'bg-green-200 text-green-800 dark:bg-green-700 dark:text-green-100' : 'bg-blue-200 text-blue-800 dark:bg-blue-700 dark:text-blue-100'}`}>
                    {window.type === 'high_focus' ? 'High Focus' : 'Low Energy'}
                  </span>
                </div>
                <div className="flex space-x-2">
                  <button
                    onClick={() => handleEditClick(window)}
                    className="text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300"
                    aria-label="Edit Window"
                  >
                    ✏️
                  </button>
                  <button
                    onClick={() => handleDeleteWindow(window.id)}
                    className="text-red-600 hover:text-red-800 dark:text-red-400 dark:hover:text-red-300"
                    aria-label="Delete Window"
                  >
                    🗑️
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

export default EnergyPreferences;

