import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { useLocation, useNavigate } from 'react-router-dom';
import { db, auth } from '../firebase/config';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { normalizeTaskFromDb } from '../services/normalization';
import { getDayName, minutesToTimeString } from '../services/timetableModels';

const SearchView = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [currentUser, setCurrentUser] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [projects, setProjects] = useState(new Map());
  const [blocks, setBlocks] = useState([]);
  const [loading, setLoading] = useState(true);

  const queryParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const searchQuery = queryParams.get('q') || '';
  const normalizedQuery = searchQuery.trim().toLowerCase();

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
    });
    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    if (!currentUser) {
      setTasks([]);
      setProjects(new Map());
      setBlocks([]);
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    const tasksQuery = query(collection(db, 'tasks'), where('userId', '==', currentUser.uid));
    const projectsQuery = query(collection(db, 'projects'), where('userId', '==', currentUser.uid));
    const blocksQuery = query(collection(db, 'timetable_blocks'), where('userId', '==', currentUser.uid));

    const unsubTasks = onSnapshot(tasksQuery, (snapshot) => {
      const fetchedTasks = snapshot.docs.map((doc) => normalizeTaskFromDb({ id: doc.id, ...doc.data() }));
      setTasks(fetchedTasks);
      setLoading(false);
    });

    const unsubProjects = onSnapshot(projectsQuery, (snapshot) => {
      const map = new Map();
      snapshot.docs.forEach((doc) => {
        map.set(doc.id, { id: doc.id, ...doc.data() });
      });
      setProjects(map);
    });

    const unsubBlocks = onSnapshot(blocksQuery, (snapshot) => {
      const fetchedBlocks = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
      setBlocks(fetchedBlocks);
    });

    return () => {
      unsubTasks();
      unsubProjects();
      unsubBlocks();
    };
  }, [currentUser]);

  const searchResults = useMemo(() => {
    if (!normalizedQuery) {
      return {
        taskResults: [],
        projectResults: [],
        blockResults: [],
      };
    }

    const taskResults = tasks.filter((task) => {
      const projectName = projects.get(task.projectId)?.name || '';
      const candidateText = [
        task.title,
        task.description,
        task.outcome,
        projectName,
        ...(task.tags || []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return candidateText.includes(normalizedQuery);
    });

    const projectResults = [...projects.values()].filter((project) =>
      String(project.name || '').toLowerCase().includes(normalizedQuery)
    );

    const blockResults = blocks.filter((block) => {
      const candidateText = [
        block.title,
        block.name,
        block.description,
        block.category,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return candidateText.includes(normalizedQuery);
    });

    return { taskResults, projectResults, blockResults };
  }, [normalizedQuery, tasks, projects, blocks]);

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    const trimmed = searchQuery.trim();
    navigate(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : '/search');
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        backgroundColor: 'var(--bg-color)',
        padding: 'var(--spacing-6)',
      }}
    >
      <div style={{
        marginBottom: 'var(--spacing-6)',
        paddingBottom: 'var(--spacing-4)',
        borderBottom: '1px solid var(--border-color)',
      }}>
        <h1 style={{
          fontSize: '32px',
          fontWeight: 700,
          color: 'var(--text-color-dark)',
          margin: '0 0 var(--spacing-2) 0',
          letterSpacing: '-0.03em',
        }}>
          Search
        </h1>
        <p style={{
          fontSize: '15px',
          color: 'var(--text-color-light)',
          margin: 0,
        }}>
          Find tasks, projects, and scheduled commitments across your workspace.
        </p>
      </div>

      <form
        onSubmit={handleSearchSubmit}
        style={{
          display: 'flex',
          gap: 'var(--spacing-2)',
          marginBottom: 'var(--spacing-6)',
        }}
      >
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => navigate(`/search?q=${encodeURIComponent(e.target.value)}`)}
          placeholder="Type to search..."
          aria-label="Search query"
          style={{
            flex: 1,
            padding: 'var(--spacing-3)',
            borderRadius: 'var(--radius-lg)',
            border: '1px solid var(--border-color)',
            backgroundColor: 'var(--input-bg)',
            color: 'var(--text-color)',
            fontSize: '14px',
          }}
        />
        <button
          type="submit"
          style={{
            padding: 'var(--spacing-3) var(--spacing-4)',
            borderRadius: 'var(--radius-lg)',
            border: 'none',
            backgroundColor: 'var(--primary-color)',
            color: '#fff',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Search
        </button>
      </form>

      <div style={{
        display: 'grid',
        gap: 'var(--spacing-4)',
        flex: 1,
        minHeight: 0,
      }}>
        {loading ? (
          <div style={{ color: 'var(--text-color-light)' }}>Loading search results…</div>
        ) : !normalizedQuery ? (
          <div style={{
            padding: 'var(--spacing-6)',
            borderRadius: 'var(--radius-lg)',
            backgroundColor: 'var(--secondary-bg)',
            border: '1px solid var(--border-color)',
            color: 'var(--text-color-light)',
          }}>
            Enter a search term to explore tasks, projects, and timetable blocks.
          </div>
        ) : (
          <>
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: 'var(--spacing-4)',
            }}>
              <div style={{
                padding: 'var(--spacing-4)',
                borderRadius: 'var(--radius-lg)',
                backgroundColor: 'var(--secondary-bg)',
                border: '1px solid var(--border-color)',
              }}>
                <div style={{ fontSize: '14px', color: 'var(--text-color-light)', marginBottom: 'var(--spacing-2)' }}>Tasks</div>
                <div style={{ fontSize: '28px', fontWeight: 700, color: 'var(--text-color-dark)' }}>{searchResults.taskResults.length}</div>
              </div>
              <div style={{
                padding: 'var(--spacing-4)',
                borderRadius: 'var(--radius-lg)',
                backgroundColor: 'var(--secondary-bg)',
                border: '1px solid var(--border-color)',
              }}>
                <div style={{ fontSize: '14px', color: 'var(--text-color-light)', marginBottom: 'var(--spacing-2)' }}>Projects</div>
                <div style={{ fontSize: '28px', fontWeight: 700, color: 'var(--text-color-dark)' }}>{searchResults.projectResults.length}</div>
              </div>
              <div style={{
                padding: 'var(--spacing-4)',
                borderRadius: 'var(--radius-lg)',
                backgroundColor: 'var(--secondary-bg)',
                border: '1px solid var(--border-color)',
              }}>
                <div style={{ fontSize: '14px', color: 'var(--text-color-light)', marginBottom: 'var(--spacing-2)' }}>Timetable</div>
                <div style={{ fontSize: '28px', fontWeight: 700, color: 'var(--text-color-dark)' }}>{searchResults.blockResults.length}</div>
              </div>
            </div>

            {searchResults.taskResults.length > 0 && (
              <section style={{
                padding: 'var(--spacing-4)',
                borderRadius: 'var(--radius-lg)',
                backgroundColor: 'var(--secondary-bg)',
                border: '1px solid var(--border-color)',
              }}>
                <h2 style={{ margin: 0, fontSize: '18px', color: 'var(--text-color-dark)' }}>Matching Tasks</h2>
                <div style={{ marginTop: 'var(--spacing-3)', display: 'grid', gap: 'var(--spacing-3)' }}>
                  {searchResults.taskResults.map((task) => (
                    <div key={task.id} style={{ padding: 'var(--spacing-3)', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-color)', border: '1px solid var(--border-color)' }}>
                      <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-color-dark)' }}>{task.title}</div>
                      <div style={{ fontSize: '13px', color: 'var(--text-color-light)', marginTop: '0.25rem' }}>{task.description || 'No description'}</div>
                      <div style={{ marginTop: '0.75rem', display: 'flex', gap: 'var(--spacing-2)', flexWrap: 'wrap', color: 'var(--text-color-light)', fontSize: '12px' }}>
                        <span>{projects.get(task.projectId)?.name || 'No project'}</span>
                        <span>Priority {task.priorityScore ?? '—'}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {searchResults.projectResults.length > 0 && (
              <section style={{
                padding: 'var(--spacing-4)',
                borderRadius: 'var(--radius-lg)',
                backgroundColor: 'var(--secondary-bg)',
                border: '1px solid var(--border-color)',
              }}>
                <h2 style={{ margin: 0, fontSize: '18px', color: 'var(--text-color-dark)' }}>Matching Projects</h2>
                <div style={{ marginTop: 'var(--spacing-3)', display: 'grid', gap: 'var(--spacing-3)' }}>
                  {searchResults.projectResults.map((project) => (
                    <div key={project.id} style={{ padding: 'var(--spacing-3)', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-color)', border: '1px solid var(--border-color)' }}>
                      <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-color-dark)' }}>{project.name}</div>
                      <div style={{ marginTop: '0.5rem', fontSize: '13px', color: 'var(--text-color-light)' }}>Project ID: {project.id}</div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {searchResults.blockResults.length > 0 && (
              <section style={{
                padding: 'var(--spacing-4)',
                borderRadius: 'var(--radius-lg)',
                backgroundColor: 'var(--secondary-bg)',
                border: '1px solid var(--border-color)',
              }}>
                <h2 style={{ margin: 0, fontSize: '18px', color: 'var(--text-color-dark)' }}>Matching Timetable Blocks</h2>
                <div style={{ marginTop: 'var(--spacing-3)', display: 'grid', gap: 'var(--spacing-3)' }}>
                  {searchResults.blockResults.map((block) => (
                    <div key={block.id} style={{ padding: 'var(--spacing-3)', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-color)', border: '1px solid var(--border-color)' }}>
                      <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-color-dark)' }}>{block.title || block.name || 'Untitled block'}</div>
                      <div style={{ fontSize: '13px', color: 'var(--text-color-light)', marginTop: '0.25rem' }}>{block.description || block.category || 'Scheduled commitment'}</div>
                      <div style={{ marginTop: '0.75rem', display: 'flex', gap: 'var(--spacing-2)', flexWrap: 'wrap', color: 'var(--text-color-light)', fontSize: '12px' }}>
                        <span>{getDayName(block.day || 0)}</span>
                        <span>{minutesToTimeString(block.startMinutes || 0)} – {minutesToTimeString(block.endMinutes || 0)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {searchResults.taskResults.length === 0 && searchResults.projectResults.length === 0 && searchResults.blockResults.length === 0 && (
              <div style={{
                padding: 'var(--spacing-6)',
                borderRadius: 'var(--radius-lg)',
                backgroundColor: 'var(--secondary-bg)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-color-light)',
              }}>
                No matches found for "{searchQuery}". Try a broader keyword like task name, project, or commitment.
              </div>
            )}
          </>
        )}
      </div>
    </motion.div>
  );
};

export default SearchView;
