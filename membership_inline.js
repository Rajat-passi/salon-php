
(function(){
 const API=new URL("api/",document.baseURI).href;
 const $=id=>document.getElementById(id);
 const token=()=>localStorage.getItem("access_token")||"";
 const salonId=()=>{for(const k of ["selected_salon","salon_id"]){const v=String(localStorage.getItem(k)||"").trim();if(v&&v!=="0"&&v!=="null"&&v!=="undefined")return v}return ""};
 function headers(json){const h={Authorization:"Bearer "+token()};if(json)h["Content-Type"]="application/json";return h}
 function esc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#039;"}[c]))}
 async function api(endpoint,opt={}){opt.headers=Object.assign({},headers(!!opt.body),opt.headers||{});let r=await fetch(API+endpoint,opt);let t=await r.text();let d={};try{d=t?JSON.parse(t):{}}catch(e){throw new Error(t||"Invalid server response")};if(!r.ok||d.status===false)throw new Error(d.message||"Request failed");return d}
 function num(v){return Number(v||0).toLocaleString("en-IN",{minimumFractionDigits:0,maximumFractionDigits:2})}
 function render(items){$("membershipCount").textContent=`${items.length} ${items.length===1?'plan':'plans'}`;if(!items.length){$("membershipRows").innerHTML='<tr><td colspan="7" class="membership-empty">No memberships found. Use Add Membership to create your first plan.</td></tr>';return}$("membershipRows").innerHTML=items.map(x=>`<tr><td><span class="membership-name">${esc(x.name)}</span></td><td>${num(x.weekday_discount)}%</td><td>${num(x.weekend_discount)}%</td><td>${esc(x.duration_days)}</td><td><span class="membership-amount">₹${num(x.amount)}</span></td><td><span class="membership-status ${Number(x.status)?'':'off'}">${Number(x.status)?'Active':'Inactive'}</span></td><td><div class="membership-actions"><button class="btn btn-sm btn-outline-primary edit-m" data-id="${x.id}" title="Edit"><em class="icon ni ni-edit"></em></button><button class="btn btn-sm btn-outline-danger del-m" data-id="${x.id}" title="Delete"><em class="icon ni ni-trash"></em></button></div></td></tr>`).join("")}
 let cache=[];
 async function load(){if(!salonId()){$("membershipRows").innerHTML='<tr><td colspan="7" class="membership-empty">Please select a salon first.</td></tr>';return}try{const d=await api(`get_memberships.php?salon_id=${encodeURIComponent(salonId())}`);cache=d.data||[];render(cache)}catch(e){$("membershipRows").innerHTML=`<tr><td colspan="7" class="membership-empty">${esc(e.message)}</td></tr>`}}
 let memberCustomers=[];
 function money(v){return `₹${Number(v||0).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2})}`}
 function renderMemberCustomers(items){
   const q=( $("membershipCustomerSearch").value || "").trim().toLowerCase();
   const filtered=items.filter(x=>String(x.customer_name||"").toLowerCase().includes(q)||String(x.customer_phone||"").toLowerCase().includes(q));
   if(!filtered.length){$("membershipCustomerList").innerHTML='<div class="membership-customer-empty">No customers with an active membership found.</div>';return;}
   $("membershipCustomerList").innerHTML=filtered.map(x=>`<div class="membership-customer-item">
     <div><a href="#" class="membership-customer-link member-customer-edit" data-id="${x.customer_id}">${esc(x.customer_name)}</a>
       <div class="membership-customer-meta">${esc(x.customer_phone)} · ${esc(x.membership_name||"Membership")}</div></div>
     <div class="membership-customer-balance"><strong>${money(x.balance_amount)} balance</strong><span>Used ${money(x.used_amount)}</span></div>
   </div>`).join("");
 }
 async function loadMemberCustomers(){
   $("membershipCustomerList").innerHTML='<div class="membership-loading">Loading customers...</div>';
   if(!salonId()){ $("membershipCustomerList").innerHTML='<div class="membership-customer-empty">Please select a salon first.</div>'; return; }
   try{const d=await api(`get_membership_customers.php?salon_id=${encodeURIComponent(salonId())}`);memberCustomers=d.data||[];renderMemberCustomers(memberCustomers)}
   catch(e){$("membershipCustomerList").innerHTML=`<div class="membership-customer-empty text-danger">${esc(e.message)}</div>`}
 }
 function openCustomerEditor(x){
   $("membershipCustomerId").value=x.customer_id||"";$("membershipCustomerName").value=x.customer_name||"";$("membershipCustomerPhone").value=x.customer_phone||"";$("membershipCustomerEmail").value=x.customer_email||"";
   $("membershipCustomerPlan").value=x.membership_name||"Membership";$("membershipCustomerAmount").value=money(x.membership_amount);$("membershipCustomerUsed").value=money(x.used_amount);$("membershipCustomerBalance").value=money(x.balance_amount);$("membershipCustomerEditAlert").className="alert d-none";
   const listModal=bootstrap.Modal.getInstance($("membershipCustomersModal"));if(listModal)listModal.hide();
   bootstrap.Modal.getOrCreateInstance($("membershipCustomerEditModal")).show();
 }
 $("membershipCustomersBtn").addEventListener("click",()=>{loadMemberCustomers();bootstrap.Modal.getOrCreateInstance($("membershipCustomersModal")).show()});
 $("membershipCustomerSearch").addEventListener("input",()=>renderMemberCustomers(memberCustomers));
 $("membershipCustomerList").addEventListener("click",e=>{const a=e.target.closest(".member-customer-edit");if(!a)return;e.preventDefault();const x=memberCustomers.find(v=>String(v.customer_id)===String(a.dataset.id));if(x)openCustomerEditor(x)});
 $("membershipCustomerEditForm").addEventListener("submit",async e=>{e.preventDefault();const alertBox=$("membershipCustomerEditAlert");alertBox.className="alert d-none";const payload={customer_id:Number($("membershipCustomerId").value),salon_id:Number(salonId()),name:$("membershipCustomerName").value.trim(),phone:$("membershipCustomerPhone").value.trim(),email:$("membershipCustomerEmail").value.trim()};try{const d=await api("update_membership_customer.php",{method:"POST",body:JSON.stringify(payload)});alertBox.textContent=d.message||"Customer details updated successfully";alertBox.className="alert alert-success";const x=memberCustomers.find(v=>Number(v.customer_id)===payload.customer_id);if(x){x.customer_name=payload.name;x.customer_phone=payload.phone;x.customer_email=payload.email}setTimeout(()=>{bootstrap.Modal.getOrCreateInstance($("membershipCustomerEditModal")).hide();},500)}catch(err){alertBox.textContent=err.message;alertBox.className="alert alert-danger"}});
 function reset(){$("membershipForm").reset();$("membershipId").value="";$("membershipFormTitle").textContent="ADD MEMBERSHIP";$("membershipSave").textContent="Add Membership";$("membershipCancel").style.display="none";$("mStatus").checked=true;$("mWeekday").value=0;$("mWeekend").value=0}
 function fill(x){$("membershipId").value=x.id;$("mName").value=x.name||"";$("mDuration").value=x.duration_days||0;$("mAmount").value=x.amount||0;$("mInitialPoints").value=x.initial_points||0;$("mPointValue").value=x.point_value||0;$("mPointDuration").value=x.point_duration_days||0;$("mMaxDiscount").value=x.max_discount||0;$("mMinBill").value=x.min_bill_amount||0;$("mInterval").value=x.interval_days||0;$("mType").value=x.membership_type||"Paid";$("mDiscountType").value=x.discount_type||"Percentage";$("mStatus").checked=Number(x.status)!==0;$("mWeekday").value=x.weekday_discount||0;$("mWeekend").value=x.weekend_discount||0;$("membershipFormTitle").textContent="EDIT MEMBERSHIP";$("membershipSave").textContent="Update Membership";$("membershipCancel").style.display="inline-block";window.scrollTo({top:0,behavior:"smooth"})}
 $("membershipForm").addEventListener("submit",async e=>{e.preventDefault();const payload={salon_id:Number(salonId()),id:Number($("membershipId").value||0),name:$("mName").value.trim(),duration_days:Number($("mDuration").value||0),amount:Number($("mAmount").value||0),initial_points:Number($("mInitialPoints").value||0),point_value:Number($("mPointValue").value||0),point_duration_days:Number($("mPointDuration").value||0),max_discount:Number($("mMaxDiscount").value||0),min_bill_amount:Number($("mMinBill").value||0),interval_days:Number($("mInterval").value||0),membership_type:$("mType").value,discount_type:$("mDiscountType").value,status:$("mStatus").checked,weekday_discount:Number($("mWeekday").value||0),weekend_discount:Number($("mWeekend").value||0)};if(!payload.name){alert("Membership name is required");return}try{const edit=payload.id>0;const d=await api(edit?"update_membership.php":"add_membership.php",{method:"POST",body:JSON.stringify(payload)});alert(d.message||"Saved");reset();load()}catch(err){alert(err.message)}});
 $("membershipCancel").addEventListener("click",reset);$("addMembershipTop").addEventListener("click",()=>{$("mName").focus();window.scrollTo({top:0,behavior:"smooth"})});
 $("membershipRows").addEventListener("click",async e=>{const edit=e.target.closest(".edit-m"),del=e.target.closest(".del-m");if(edit){const x=cache.find(v=>String(v.id)===edit.dataset.id);if(x)fill(x)}if(del){const x=cache.find(v=>String(v.id)===del.dataset.id);if(!x||!confirm(`Delete membership "${x.name}"?`))return;try{const d=await api("delete_membership.php",{method:"POST",body:JSON.stringify({id:Number(x.id),salon_id:Number(salonId())})});alert(d.message||"Deleted");load()}catch(err){alert(err.message)}}});
 load();
})();
