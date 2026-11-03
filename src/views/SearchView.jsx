import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { HiSearch } from 'react-icons/hi';
import { db, auth } from '../firebase/config';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { normalizeTaskFromDb } from '../services/normalization';
import { normalizeProjectFromDb } from '../services/projectModel';
import { ProjectColorLabel } from '../components/ProjectColorIndicator';
import { getProjectAccentStyle, resolveProjectColor } from '../services/projectColor';
import { getDayName, formatDisplayTimeRange } from '../services/timetableModels';
import { getUserPriorityLabel } from '../services/priorityEngine';
import './SearchView.css';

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
        map.set(doc.id, normalizeProjectFromDb({ id: doc.id, ...doc.data() }));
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
    <div className="page-shell search-page">
      <header className="page-header page-header--sticky">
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

      <div>
        {loading ? (
          <div className="today-plan-loading">
            <div className="skeleton skeleton-title" />
            <div className="skeleton skeleton-text" />
            <div className="skeleton skeleton-text" style={{ width: '70%' }} />
          </div>
        ) : !normalizedQuery ? (
          <p className="search-empty">
            Enter a keyword to find tasks, projects, and timetable blocks.
          </p>
        ) : (
          <>
            <div className="search-stats">
              {[
                { label: 'Tasks', count: searchResults.taskResults.length },
                { label: 'Projects', count: searchResults.projectResults.length },
                { label: 'Timetable', count: searchResults.blockResults.length },
              ].map((stat) => (
                <span key={stat.label}>
                  {stat.label} <strong>{stat.count}</strong>
                </span>
              ))}
            </div>

            {searchResults.taskResults.length > 0 && (
              <section className="search-section">
                <h2>Tasks</h2>
                {searchResults.taskResults.map((task) => (
                    <div key={task.id} className="search-result">
                      <div className="search-result__title">{task.title}</div>
                      <div className="search-result__meta">
                        {task.projectId && projects.get(task.projectId) ? (
                          <ProjectColorLabel project={projects.get(task.projectId)} />
                        ) : null}
                        <span>{getUserPriorityLabel(task.priority)}</span>
                      </div>
                    </div>
                ))}
              </section>
            )}

            {searchResults.projectResults.length > 0 && (
              <section className="search-section">
                <h2>Projects</h2>
                {searchResults.projectResults.map((project) => (
                    <div
                      key={project.id}
                      className="search-result"
                      style={resolveProjectColor(project) ? getProjectAccentStyle(project.color) : undefined}
                    >
                      <ProjectColorLabel project={project} />
                    </div>
                ))}
              </section>
            )}

            {searchResults.blockResults.length > 0 && (
              <section className="search-section">
                <h2>Timetable</h2>
                {searchResults.blockResults.map((block) => (
                    <div key={block.id} className="search-result">
                      <div className="search-result__title">
                        {block.title || block.name || 'Untitled block'}
                      </div>
                      <div className="search-result__meta">
                        <span>{getDayName(block.day || 0)}</span>
                        <span>
                          {formatDisplayTimeRange(block.startMinutes || 0, block.endMinutes || 0)}
                        </span>
                      </div>
                    </div>
                ))}
              </section>
            )}

            {searchResults.taskResults.length === 0 &&
              searchResults.projectResults.length === 0 &&
              searchResults.blockResults.length === 0 && (
                <p className="search-empty">
                  No matches for “{searchQuery}”.
                </p>
              )}
          </>
        )}
      </div>
    </div>
  );
};

export default SearchView;
