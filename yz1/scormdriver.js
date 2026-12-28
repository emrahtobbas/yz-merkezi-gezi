/**
 * SCORM 1.2 Runtime Wrapper for YZ-1 Etkilesimli Egitim Paketi (EBA / OBA Uyumlu)
 * Oturum yonetimi, cmi.core.lesson_location, cmi.core.score, cmi.interactions ve cmi.suspend_data
 * ile LMS baglantisi olmadiginda localStorage tabanli yerel onizleme destegi saglar.
 */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'yz1_gezi_v2';
  var MAX_SUSPEND_LEN = 3800;

  var api = null;
  var initialized = false;
  var finished = false;
  var startTimeMs = Date.now();
  var interactionCount = 0;

  function findAPI(win) {
    var attempts = 0;
    while (win && attempts < 10) {
      try {
        if (win.API) return win.API;
      } catch (e) {
        return null;
      }
      if (win.parent && win.parent !== win) {
        win = win.parent;
      } else {
        break;
      }
      attempts++;
    }
    return null;
  }

  function getAPI() {
    if (api) return api;
    api = findAPI(window);
    if (!api && window.opener) {
      try {
        api = findAPI(window.opener);
      } catch (e) {
        api = null;
      }
    }
    return api;
  }

  function formatSessionTime(ms) {
    var totalSec = Math.max(0, Math.floor(ms / 1000));
    var hrs = Math.floor(totalSec / 3600);
    var mins = Math.floor((totalSec % 3600) / 60);
    var secs = totalSec % 60;
    var hh = hrs < 10 ? '0' + hrs : '' + hrs;
    var mm = mins < 10 ? '0' + mins : '' + mins;
    var ss = secs < 10 ? '0' + secs : '' + secs;
    return hh + ':' + mm + ':' + ss;
  }

  function formatTimeOfDay() {
    var d = new Date();
    var hh = d.getHours() < 10 ? '0' + d.getHours() : '' + d.getHours();
    var mm = d.getMinutes() < 10 ? '0' + d.getMinutes() : '' + d.getMinutes();
    var ss = d.getSeconds() < 10 ? '0' + d.getSeconds() : '' + d.getSeconds();
    return hh + ':' + mm + ':' + ss;
  }

  function readLocalStore() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  }

  function writeLocalStore(obj) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
    } catch (e) {
      // ignore storage quota errors
    }
  }

  function safeLMSGet(param) {
    if (!api || !initialized) return '';
    try {
      return api.LMSGetValue(param) || '';
    } catch (e) {
      return '';
    }
  }

  function safeLMSSet(param, val) {
    if (!api || !initialized) return false;
    try {
      return api.LMSSetValue(param, String(val)) === 'true';
    } catch (e) {
      return false;
    }
  }

  function safeLMSCommit() {
    if (!api || !initialized) return false;
    try {
      return api.LMSCommit('') === 'true';
    } catch (e) {
      return false;
    }
  }

  var SCORM = {
    init: function () {
      if (initialized) return true;
      startTimeMs = Date.now();
      var found = getAPI();
      if (found) {
        try {
          var ok = found.LMSInitialize('');
          initialized = (ok === 'true' || ok === true);
        } catch (e) {
          initialized = false;
        }
      }
      if (initialized) {
        var status = safeLMSGet('cmi.core.lesson_status');
        if (!status || status === 'not attempted' || status === 'unknown') {
          safeLMSSet('cmi.core.lesson_status', 'incomplete');
        }
        var cnt = parseInt(safeLMSGet('cmi.interactions._count'), 10);
        if (!isNaN(cnt) && cnt >= 0) {
          interactionCount = cnt;
        }
        safeLMSCommit();
      }
      return initialized;
    },

    isConnected: function () {
      return initialized && !!api;
    },

    getLearnerName: function () {
      if (initialized && api) {
        var name = safeLMSGet('cmi.core.student_name');
        if (name) return name;
      }
      var ls = readLocalStore();
      return ls.learnerName || 'Öğretmen (Yerel Önizleme)';
    },

    setLocation: function (slideId) {
      var val = String(slideId);
      var ls = readLocalStore();
      ls.lesson_location = val;
      writeLocalStore(ls);
      if (initialized && api) {
        safeLMSSet('cmi.core.lesson_location', val);
        safeLMSCommit();
      }
    },

    getLocation: function () {
      if (initialized && api) {
        var loc = safeLMSGet('cmi.core.lesson_location');
        if (loc) return loc;
      }
      var ls = readLocalStore();
      return ls.lesson_location || '';
    },

    setStatus: function (status) {
      var allowed = ['incomplete', 'completed', 'passed', 'failed'];
      if (allowed.indexOf(status) === -1) return;
      var ls = readLocalStore();
      ls.lesson_status = status;
      writeLocalStore(ls);
      if (initialized && api) {
        safeLMSSet('cmi.core.lesson_status', status);
        safeLMSCommit();
      }
    },

    getStatus: function () {
      if (initialized && api) {
        var st = safeLMSGet('cmi.core.lesson_status');
        if (st) return st;
      }
      var ls = readLocalStore();
      return ls.lesson_status || 'incomplete';
    },

    setScore: function (raw, min, max) {
      var r = Math.round(Number(raw) || 0);
      var mn = typeof min === 'number' ? min : 0;
      var mx = typeof max === 'number' ? max : 100;
      var ls = readLocalStore();
      ls.score = { raw: r, min: mn, max: mx };
      writeLocalStore(ls);
      if (initialized && api) {
        safeLMSSet('cmi.core.score.min', mn);
        safeLMSSet('cmi.core.score.max', mx);
        safeLMSSet('cmi.core.score.raw', r);
        safeLMSCommit();
      }
    },

    recordInteraction: function (id, type, studentResponse, correctResponse, result, description) {
      var cleanId = String(id || ('q_' + interactionCount)).replace(/\s+/g, '_').slice(0, 64);
      var cleanType = type || 'choice';
      var cleanStudent = String(studentResponse || '').slice(0, 250);
      var cleanCorrect = String(correctResponse || '').slice(0, 250);
      var cleanResult = (result === 'correct' || result === true) ? 'correct' : (result === 'wrong' || result === false ? 'wrong' : 'neutral');
      var timeStr = formatTimeOfDay();

      var ls = readLocalStore();
      if (!Array.isArray(ls.interactions)) ls.interactions = [];
      ls.interactions.push({
        id: cleanId,
        type: cleanType,
        studentResponse: cleanStudent,
        correctResponse: cleanCorrect,
        result: cleanResult,
        description: String(description || '').slice(0, 200),
        time: new Date().toISOString()
      });
      if (ls.interactions.length > 100) {
        ls.interactions = ls.interactions.slice(-100);
      }
      writeLocalStore(ls);

      if (initialized && api) {
        var idx = interactionCount++;
        var prefix = 'cmi.interactions.' + idx + '.';
        safeLMSSet(prefix + 'id', cleanId);
        safeLMSSet(prefix + 'type', cleanType);
        safeLMSSet(prefix + 'student_response', cleanStudent);
        if (cleanCorrect) {
          safeLMSSet(prefix + 'correct_responses.0.pattern', cleanCorrect);
        }
        safeLMSSet(prefix + 'result', cleanResult);
        safeLMSSet(prefix + 'time', timeStr);
        safeLMSCommit();
      }
    },

    saveState: function (stateObj) {
      var payload = stateObj || {};
      var ls = readLocalStore();
      ls.suspend_data = payload;
      writeLocalStore(ls);

      if (initialized && api) {
        var serialized = '';
        try {
          serialized = JSON.stringify(payload);
        } catch (e) {
          serialized = '{}';
        }
        if (serialized.length > MAX_SUSPEND_LEN) {
          // Compact copy trimming long text fields while keeping answers & scores
          var compact = JSON.parse(serialized);
          if (compact.promptText && compact.promptText.length > 600) {
            compact.promptText = compact.promptText.slice(0, 600);
          }
          if (compact.promptFields) {
            Object.keys(compact.promptFields).forEach(function (k) {
              if (typeof compact.promptFields[k] === 'string' && compact.promptFields[k].length > 180) {
                compact.promptFields[k] = compact.promptFields[k].slice(0, 180);
              }
            });
          }
          serialized = JSON.stringify(compact);
          if (serialized.length > MAX_SUSPEND_LEN) {
            serialized = serialized.slice(0, MAX_SUSPEND_LEN);
          }
        }
        safeLMSSet('cmi.suspend_data', serialized);
        safeLMSSet('cmi.core.session_time', formatSessionTime(Date.now() - startTimeMs));
        safeLMSCommit();
      }
    },

    loadState: function () {
      if (initialized && api) {
        var raw = safeLMSGet('cmi.suspend_data');
        if (raw) {
          try {
            return JSON.parse(raw);
          } catch (e) {
            // fallback to local store
          }
        }
      }
      var ls = readLocalStore();
      return ls.suspend_data || null;
    },

    resetLocalState: function () {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch (e) {
        // ignore
      }
    },

    finish: function () {
      if (finished) return;
      finished = true;
      if (initialized && api) {
        try {
          safeLMSSet('cmi.core.session_time', formatSessionTime(Date.now() - startTimeMs));
          var st = safeLMSGet('cmi.core.lesson_status');
          if (st === 'completed' || st === 'passed') {
            safeLMSSet('cmi.core.exit', '');
          } else {
            safeLMSSet('cmi.core.exit', 'suspend');
          }
          safeLMSCommit();
          api.LMSFinish('');
        } catch (e) {
          // ignore
        }
      }
    }
  };

  window.addEventListener('beforeunload', function () {
    SCORM.finish();
  });
  window.addEventListener('pagehide', function () {
    SCORM.finish();
  });

  global.SCORM = SCORM;
})(window);
