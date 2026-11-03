import React, { useState } from 'react';

const AddCommitmentForm = ({ onAddCommitment }) => {
  const [title, setTitle] = useState('');
  // Use 'datetime-local' input type for easy date and time picking
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!title || !start || !end) return; // Basic validation

    const newCommitment = {
      id: `c_${Date.now()}`, // Simple unique ID
      title,
      start,
      end,
      color: '#64748b' // Default commitment color (slate, matches block-commitment)
    };
    onAddCommitment(newCommitment);

    // Clear the form
    setTitle('');
    setStart('');
    setEnd('');
  };

  return (
    <form onSubmit={handleSubmit} style={{ marginBottom: '20px', padding: '10px', border: '1px solid #ccc' }}>
      <h4>Add New Commitment</h4>
      <input type="text" placeholder="Title" value={title} onChange={e => setTitle(e.target.value)} required />
      <input type="datetime-local" value={start} onChange={e => setStart(e.target.value)} required />
      <input type="datetime-local" value={end} onChange={e => setEnd(e.target.value)} required />
      <button type="submit">Add Commitment</button>
    </form>
  );
};

export default AddCommitmentForm;