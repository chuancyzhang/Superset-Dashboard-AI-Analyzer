(function() {
  // Initialize Global Cache for Network Interception
  if (!window.__SUPERSET_DATA_CACHE__) {
      window.__SUPERSET_DATA_CACHE__ = {};
      window.__SUPERSET_RAW_RESPONSES__ = [];

      // Helper to extract slice_id from request body
       function getSliceIdFromRequest(body) {
           try {
               if (!body) return null;
               if (typeof body === 'string') {
                   // Check for form_data
                   // format: form_data={"slice_id":123,...} (URL encoded) or plain JSON
                   if (body.includes('form_data=')) {
                       var decoded = decodeURIComponent(body);
                       var match = decoded.match(/form_data=(.*?)(&|$)/);
                       if (match && match[1]) {
                           var fd = JSON.parse(match[1]);
                           return fd.slice_id;
                       }
                   } else {
                       // Try JSON
                       try {
                           var json = JSON.parse(body);
                           if (json.form_data) {
                               return typeof json.form_data === 'string' ? JSON.parse(json.form_data).slice_id : json.form_data.slice_id;
                           }
                       } catch (e) {}
                   }
               } else if (typeof FormData !== 'undefined' && body instanceof FormData) {
                   var fd = body.get('form_data');
                   if (fd) {
                       try {
                           return JSON.parse(fd).slice_id;
                       } catch (e) {}
                   }
               }
           } catch (e) {}
           return null;
       }

       // Helper to extract slice_id from URL parameters
       function getSliceIdFromUrl(url) {
            try {
                if (!url) return null;
                var match = url.match(/[?&]form_data=([^&]+)/);
                if (match && match[1]) {
                    var decoded = decodeURIComponent(match[1]);
                    var json = JSON.parse(decoded);
                    return json.slice_id;
                }
            } catch (e) {}
            return null;
       }
 
       // Hook XHR
       var origOpen = XMLHttpRequest.prototype.open;
       XMLHttpRequest.prototype.open = function(method, url) {
           this._url = url;
           // Try to get ID from URL immediately
           this._sliceId = getSliceIdFromUrl(url);
           return origOpen.apply(this, arguments);
       };
       
       var origSend = XMLHttpRequest.prototype.send;
       XMLHttpRequest.prototype.send = function(body) {
           var self = this;
           // If not found in URL, try body
           if (!self._sliceId) {
               self._sliceId = getSliceIdFromRequest(body);
           }
           
           self.addEventListener('load', function() {
               try {
                   if (self._url && (self._url.includes('/api/v1/chart/data') || self._url.includes('/superset/explore_json/'))) {
                       var data = JSON.parse(self.responseText);
                       window.__SUPERSET_RAW_RESPONSES__.push({
                           url: self._url,
                           ts: Date.now(),
                           data: data,
                           sliceId: self._sliceId
                       });
                   }
               } catch (e) {
                   // ignore
               }
           });
           return origSend.apply(this, arguments);
       };
 
       // Hook Fetch
       var origFetch = window.fetch;
       window.fetch = function(input, init) {
           var promise = origFetch.apply(this, arguments);
           
           var url = (typeof input === 'string') ? input : input.url;
           var capturedSliceId = getSliceIdFromUrl(url);
           
           if (!capturedSliceId && init && init.body) {
               capturedSliceId = getSliceIdFromRequest(init.body);
           }
           
           promise.then(function(response) {
               try {
                   if (url && (url.includes('/api/v1/chart/data') || url.includes('/superset/explore_json/'))) {
                       var clone = response.clone();
                       clone.json().then(function(data) {
                           window.__SUPERSET_RAW_RESPONSES__.push({
                               url: url,
                               ts: Date.now(),
                               data: data,
                               sliceId: capturedSliceId
                           });
                       }).catch(function() {});
                   }
               } catch (e) {}
           }).catch(function() {});
           return promise;
       };
      
      console.log("Superset AI: Network Interceptor Installed (v5)");
  }

  // If this script is called just to inject (e.g. from document_start), we stop here unless triggered.
  // We use a flag or message listener to trigger the extraction.
  
  if (!window.__SUPERSET_EXTRACTOR_LISTENER_ADDED__) {
      window.addEventListener("message", function(event) {
          if (event.data && event.data.type === "SUPERSET_DATA_Request") {
              extractAndSend();
          }
      });
      window.__SUPERSET_EXTRACTOR_LISTENER_ADDED__ = true;
  }
  
  // Also run immediately just in case (for backward compatibility with existing flow)
  // But wrap in a check to avoid double execution if called via script injection repeatedly
  // actually the old flow injects a NEW script tag every time.
  // So we should just run the extraction logic if we are not the initial interceptor.
  // How to detect? The initial interceptor is anonymous.
  // Let's just define the extraction function and call it.
  
  function extractAndSend() {
      var results = [];
      var failures = [];
      var meta = { ts: Date.now(), hasEcharts: !!window.echarts, scanned: 0, version: "v4_network" };
      var debugLog = [];
      
      function log(msg) {
        if (debugLog.length < 50) debugLog.push(msg);
      }

      // ... (Rest of the helper functions: getFiber, checkFiberForData, etc.)
      // COPY ALL HELPERS HERE
      
      // 1. Helper: Try to get fiber/props from a DOM node
      function getFiber(dom) {
        var keys = Object.keys(dom);
        var fiber = null;
        for (var i = 0; i < keys.length; i++) {
          var k = keys[i];
          if (k.startsWith("__reactFiber$") || 
              k.startsWith("__reactInternalInstance$") || 
              k.startsWith("__reactProps$") || 
              k.startsWith("__reactContainer$") || 
              k === "_reactInternalInstance") {
            fiber = dom[k];
            break;
          }
        }
        return fiber;
      }
    
      function logKeys(node, label) {
        if (!node) return;
        var keys = Object.keys(node);
        var reactKeys = keys.filter(function(k) { return k.indexOf("react") !== -1 || k.indexOf("React") !== -1; });
        if (reactKeys.length > 0) {
            log(label + " has React keys: " + reactKeys.join(", "));
        }
      }
    
      // 2. Helper: Check a specific Fiber for Superset data
      function checkFiberForData(fiber) {
        if (!fiber) return null;
        var cur = fiber;
        var depth = 0;
        
        // Helper to safely stringify keys
        function safeKeys(obj) {
            try { return Object.keys(obj || {}).join(","); } catch(e) { return "err"; }
        }

        while (cur && depth < 50) { 
          // Handle both Fiber (React 16+) and InternalInstance (React 15/Legacy)
          var props = cur.memoizedProps || // Fiber
                      cur.props ||         // Public Instance or Legacy Internal
                      (cur._currentElement && cur._currentElement.props); // Legacy Internal
    
          if (props) {
            // A. Direct data properties
            if (props.queriesResponse || props.payload || props.datasource || props.formData) {
              var raw = props.queriesResponse && props.queriesResponse[0] ? props.queriesResponse[0] : (props.payload || props.datasource || props.formData);
              if (raw) return { found: true, data: raw };
            }
            // B. Nested in chartProps (Standard Superset 4.0 pattern)
            if (props.chartProps) {
              var cp = props.chartProps;
              if (cp.queriesResponse || cp.payload || cp.datasource || cp.formData) {
                var raw = cp.queriesResponse && cp.queriesResponse[0] ? cp.queriesResponse[0] : (cp.payload || cp.datasource || cp.formData);
                if (raw) return { found: true, data: raw };
              }
            }
            // C. Internal data properties (sometimes in stateNode)
            var stateNode = cur.stateNode || // Fiber
                            cur._instance || // Legacy
                            (cur.getPublicInstance && cur.getPublicInstance()); // Legacy
            
            if (stateNode && stateNode.props) {
               var snp = stateNode.props;
               if (snp.chartProps) {
                  var cp = snp.chartProps;
                  if (cp.queriesResponse && cp.queriesResponse[0]) return { found: true, data: cp.queriesResponse[0] };
               }
            }
            
            // D. Special Handling for Common Superset Chart Components (ECharts, etc.)
            // Often "echartOptions" or "renderConfig" holds the full config
            if (props.echartOptions) return { found: true, data: { echarts: props.echartOptions } };
            if (props.renderConfig && props.renderConfig.echartOptions) return { found: true, data: { echarts: props.renderConfig.echartOptions } };
            if (props.option) return { found: true, data: { echarts: props.option } };
            
            // E. Simple Data Prop (Pie/Table often use just 'data')
            if (props.data && (Array.isArray(props.data) || props.data.series)) {
                // If it looks like [{name, value}] or [{x, y}]
                if (Array.isArray(props.data) && props.data.length > 0) {
                     return { found: true, data: { data: props.data } };
                }
            }
          }
          
          // Traverse Up
          if (cur.return) {
              cur = cur.return; // Fiber
          } else if (cur._hostParent) {
              cur = cur._hostParent; // Legacy
          } else if (cur._currentElement && cur._currentElement._owner) {
              cur = cur._currentElement._owner; // Legacy Owner
          } else {
              break;
          }
          depth++;
        }
        return { found: false, keys: props ? safeKeys(props) : "no_props" };
      }
    
      // 3. Strategy: Exhaustive Search within Slice AND Ancestors
      function searchDataInSlice(sliceEl, sliceId) {
        if (!sliceEl) {
            log("Slice " + sliceId + ": No slice element found");
            return null;
        }
        
        var debugLogs = [];

        // 1. Check Ancestors (Walk up 15 levels)
        var curr = sliceEl;
        for (var i = 0; i < 15 && curr; i++) {
            var fiber = getFiber(curr);
            if (fiber) {
                var res = checkFiberForData(fiber);
                if (res && res.found) {
                    return res;
                }
                if (i < 3) debugLogs.push("Ancestor " + i + ": " + (res ? res.keys : "no_res"));
            }
            curr = curr.parentElement;
        }
    
        // 2. Check the slice element itself
        var selfFiber = getFiber(sliceEl);
        if (selfFiber) {
             var selfRes = checkFiberForData(selfFiber);
             if (selfRes && selfRes.found) return selfRes;
             debugLogs.push("Self: " + (selfRes ? selfRes.keys : "no_res"));
        }
    
        // 3. Check all descendants (BFS with limit to avoid freezing)
        var queue = [sliceEl];
        var scanned = 0;
        var maxScan = 3000; // Limit scan count
        
        while (queue.length > 0 && scanned < maxScan) {
            var node = queue.shift();
            scanned++;
            
            var fiber = getFiber(node);
            if (fiber) {
                var res = checkFiberForData(fiber);
                if (res && res.found) return res;
                if (scanned < 5) debugLogs.push("Descendant " + scanned + ": " + (res ? res.keys : "no_res"));
            }
            
            var children = node.children;
            for (var i = 0; i < children.length; i++) {
                queue.push(children[i]);
            }
        }
        
        log("Slice " + sliceId + ": Scanned " + scanned + " descendants, no data");
        return { found: false, log: debugLogs.join(" | ") };
      }
    
      // 4. Helper: Get Chart Info
      function getSlice(el) {
        var slice = el.closest(".chart-slice") || el.querySelector(".chart-slice");
        if (!slice) {
            slice = el.closest("[data-test-chart-id]");
        }
        
        var id = slice ? slice.getAttribute("data-test-chart-id") : null;
        if (!id) {
          var context = slice || el;
          var a = context.querySelector('.editable-title a, a[href*="slice_id="]');
          if (a) {
            var href = a.getAttribute("href") || "";
            var match = href.match(/slice_id=(\d+)/);
            if (match) id = match[1];
          }
        }
        
        var type = slice ? slice.getAttribute("data-test-viz-type") : null;
        return { id: id, type: type, slice: slice };
      }
    
      // 5. Helper: Get ECharts Instance
      function getEchartsOptions(node) {
        if (!window.echarts) return null;
        var inst = window.echarts.getInstanceByDom(node);
        if (!inst) {
          var withId = node.querySelector("[_echarts_instance_]");
          if (withId) {
            var idAttr = withId.getAttribute("_echarts_instance_");
            if (idAttr && window.echarts.getInstanceById) inst = window.echarts.getInstanceById(idAttr);
          }
        }
        return inst ? inst.getOption() : null;
      }
      
      // 6. Network Matcher
      function matchNetworkData(id) {
          if (!window.__SUPERSET_RAW_RESPONSES__) return null;
          // Reverse search to get latest
          for (var i = window.__SUPERSET_RAW_RESPONSES__.length - 1; i >= 0; i--) {
              var entry = window.__SUPERSET_RAW_RESPONSES__[i];
              
              // Direct Match via captured Slice ID
              if (entry.sliceId && entry.sliceId == id) {
                  log("Slice " + id + ": Matched via Request Capture (URL/Body)");
                  return entry.data;
              }

              // Fallback: Fuzzy match in response content
              var d = entry.data;
              if (d && d.result && Array.isArray(d.result)) {
                  for (var j = 0; j < d.result.length; j++) {
                      var item = d.result[j];
                      // Check form_data object
                      if (item.form_data && item.form_data.slice_id == id) {
                          log("Slice " + id + ": Matched via Response form_data");
                          return item;
                      }
                      // Check form_data string
                      if (item.form_data && typeof item.form_data === 'string' && item.form_data.indexOf('"slice_id":' + id) !== -1) {
                          log("Slice " + id + ": Matched via Response form_data string");
                          return item;
                      }
                  }
              }
          }
          return null;
      }

      // Execution Logic
      try {
        var selectors = [
            ".chart-container", 
            ".superset-chart-viz", 
            ".echarts_area", 
            ".echarts_timeseries_bar", 
            ".pie", 
            "[id^='chart-id-']",
            ".dashboard-component-chart"
        ];
        var nodes = document.querySelectorAll(selectors.join(", "));
        meta.scanned = nodes.length;
    
        var processedSlices = new Set();
    
        nodes.forEach(function(node, idx) {
          var info = getSlice(node);
          var id = info.id || "unknown_" + idx;
          
          if (info.id && processedSlices.has(info.id)) return;
          if (info.id) processedSlices.add(info.id);
    
          var type = info.type || "unknown";
          
          // Try 1: ECharts
          var ech = getEchartsOptions(node);
          
          // Try 2: React Props
          var propsData = null;
          var searchScope = info.slice || node.parentElement || node; 
          var propsRes = searchDataInSlice(searchScope, id);
          if (propsRes && propsRes.found) {
              propsData = propsRes.data;
          }
          
          // Try 3: Network Cache
          var netData = null;
          if (id !== "unknown") {
              netData = matchNetworkData(id);
              if (netData) log("Slice " + id + ": Found data in network cache");
          }
    
          // ALWAYS push result, even if empty, to provide debug info to contentScript
          var debugInfo = {
              fiberFound: !!(propsRes),
              echartsFound: !!ech,
              networkFound: !!netData,
              scanLog: propsRes ? propsRes.log : "no_search_log"
          };

          results.push({ 
                id: id, 
                type: type, 
                echarts: ech || null, 
                props: propsData || null,
                network: netData || null,
                debug: debugInfo
          });
          
          if (!(ech || propsData || netData)) {
            failures.push({ 
              id: id, 
              type: type, 
              reason: "no_data_v4_network_check",
              scope: info.slice ? "slice_found" : "no_slice_element"
            });
          }
        });
    
        window.postMessage({ type: "SUPERSET_DATA_Response", payload: { results: results, debug: { meta: meta, failures: failures, logs: debugLog } } }, "*");
      } catch (err) {
        window.postMessage({ type: "SUPERSET_DATA_Response", payload: { results: [], debug: { meta: meta, error: String(err && err.message ? err.message : err), logs: debugLog } } }, "*");
      }
  }
  
  // If we were injected via the old method (script tag with no message listener setup), we should run immediately.
  // But since we now set up a message listener, we can wait for the request.
  // HOWEVER, the contentScript sends the request immediately after injecting.
  // So it should work.
  // To be safe for the "first run" where the script is injected and then the message comes:
  // The message listener is set up above.
  
})();
