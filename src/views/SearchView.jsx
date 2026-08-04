import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { useLocation, useNavigate } from 'react-router-dom';
import { HiSearch } from 'react-icons/hi';
import { db, auth } from '../firebase/config';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { normalizeTaskFromDb } from '../services/normalization';
import { getDayName, minutesToTimeString } from '../services/timetableModels';
import { getPriorityLabel } from '../services/priorityEngine';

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
      return { taskResults: [], projectResults: [], blockResults: [] };
    }

    const taskResults = tasks.filter((task) => {
      const projectName = projects.get(task.projectId)?.name || '';
      const candidateText = [task.title, task.description, task.outcome, projectName, ...(task.tags || [])]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return candidateText.includes(normalizedQuery);
    });

    const projectResults = [...projects.values()].filter((project) =>
      String(project.name || '').toLowerCase().includes(normalizedQuery)
    );

    const blockResults = blocks.filter((block) => {
      const candidateText = [block.title, block.name, block.description, block.category]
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
      transition={{ duration: 0.25 }}
      className="page-shell"
      style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}
    >
      <header className="page-header">
        <h1 className="page-header__title">Search</h1>
        <p className="page-header__subtitle">
          Find tasks, projects, and scheduled commitments across your workspace.
        </p>
      </header>

      <form onSubmit={handleSearchSubmit} className="search-form">
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => navigate(`/search?q=${encodeURIComponent(e.target.value)}`)}
          placeholder="Filter by keyword…"
          aria-label="Search query"
          className="input input-search"
        />
        <button type="submit" className="btn btn-primary">
          <HiSearch className="icon icon-sm" />
          Search
        </button>
      </form>

      <div style={{ display: 'grid', gap: 'var(--spacing-4)', flex: 1, minHeight: 0 }}>
        {loading ? (
          <div className="today-plan-loading">
            <div className="skeleton skeleton-title" />
            <div className="skeleton skeleton-text" />
            <div className="skeleton skeleton-text" style={{ width: '70%' }} />
          </div>
        ) : !normalizedQuery ? (
          <div className="card card-lg text-light">
            Enter a search term to explore tasks, projects, and timetable blocks.
          </div>
        ) : (
          <>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                gap: 'var(--spacing-3)',
              }}
            >
              {[
                { label: 'Tasks', count: searchResults.taskResults.length },
                { label: 'Projects', count: searchResults.projectResults.length },
                { label: 'Timetable', count: searchResults.blockResults.length },
              ].map((stat) => (
                <div key={stat.label} className="card card-sm">
                  <div className="metadata">{stat.label}</div>
                  <div
                    style={{
                      fontSize: 'var(--font-size-3xl)',
                      fontWeight: 'var(--font-weight-semibold)',
                      color: 'var(--text-color-dark)',
                      marginTop: 'var(--spacing-1)',
                    }}
                  >
                    {stat.count}
                  </div>
                </div>
              ))}
            </div>

            {searchResults.taskResults.length > 0 && (
              <section className="card">
                <h2 style={{ margin: 0, fontSize: 'var(--font-size-lg)', color: 'var(--text-color-dark)' }}>
                  Matching Tasks
                </h2>
                <div style={{ marginTop: 'var(--spacing-3)', display: 'grid', gap: 'var(--spacing-2)' }}>
                  {searchResults.taskResults.map((task) => (
                    <div key={task.id} className="card card-sm" style={{ boxShadow: 'none' }}>
                      <div className="font-medium text-dark">{task.title}</div>
                      <div className="text-sm text-light" style={{ marginTop: 4 }}>
                        {task.description || 'No description'}
                      </div>
                      <div className="metadata" style={{ marginTop: 'var(--spacing-2)', display: 'flex', gap: 'var(--spacing-2)' }}>
                        <span>{projects.get(task.projectId)?.name || 'No project'}</span>
                        <span>{getPriorityLabel(task.priorityScore || task.priority * 20)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {searchResults.projectResults.length > 0 && (
              <section className="card">
                <h2 style={{ margin: 0, fontSize: 'var(--font-size-lg)', color: 'var(--text-color-dark)' }}>
                  Matching Projects
                </h2>
                <div style={{ marginTop: 'var(--spacing-3)', display: 'grid', gap: 'var(--spacing-2)' }}>
                  {searchResults.projectResults.map((project) => (
                    <div key={project.id} className="card card-sm" style={{ boxShadow: 'none' }}>
                      <div className="font-medium text-dark">{project.name}</div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {searchResults.blockResults.length > 0 && (
              <section className="card">
                <h2 style={{ margin: 0, fontSize: 'var(--font-size-lg)', color: 'var(--text-color-dark)' }}>
                  Matching Timetable Blocks
                </h2>
                <div style={{ marginTop: 'var(--spacing-3)', display: 'grid', gap: 'var(--spacing-2)' }}>
                  {searchResults.blockResults.map((block) => (
                    <div key={block.id} className="card card-sm" style={{ boxShadow: 'none' }}>
                      <div className="font-medium text-dark">
                        {block.title || block.name || 'Untitled block'}
                      </div>
                      <div className="text-sm text-light" style={{ marginTop: 4 }}>
                        {block.description || block.category || 'Scheduled commitment'}
                      </div>
                      <div className="metadata" style={{ marginTop: 'var(--spacing-2)', display: 'flex', gap: 'var(--spacing-2)' }}>
                        <span>{getDayName(block.day || 0)}</span>
                        <span>
                          {minutesToTimeString(block.startMinutes || 0)} –{' '}
                          {minutesToTimeString(block.endMinutes || 0)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {searchResults.taskResults.length === 0 &&
              searchResults.projectResults.length === 0 &&
              searchResults.blockResults.length === 0 && (
                <div className="card card-lg text-light">
                  No matches found for &ldquo;{searchQuery}&rdquo;. Try a broader keyword.
                </div>
              )}
          </>
        )}
      </div>
    </motion.div>
  );
};

export default SearchView;
