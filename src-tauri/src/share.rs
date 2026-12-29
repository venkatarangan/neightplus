use tauri::WebviewWindow;

const MAX_SHARE_BYTES: usize = 50_000;

#[tauri::command]
pub async fn share_text(window: WebviewWindow, text: String) -> Result<(), String> {
    crate::local(&window)?;
    if text.is_empty() {
        return Err("There is no document text to share.".into());
    }
    if text.len() > MAX_SHARE_BYTES {
        return Err("Sharing supports up to 50 KB of text.".into());
    }

    #[cfg(any(target_os = "windows", target_os = "macos"))]
    {
        desktop::show(window, text).await
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        Err("System sharing is unavailable. You can copy the text from the editor.".into())
    }
}

#[cfg(target_os = "macos")]
mod desktop {
    use objc2::{
        define_class, msg_send,
        rc::Retained,
        runtime::{AnyObject, NSObject, NSObjectProtocol, ProtocolObject},
        AnyThread, MainThreadMarker, MainThreadOnly,
    };
    use objc2_app_kit::{
        NSSharingService, NSSharingServicePicker, NSSharingServicePickerDelegate, NSWindow,
    };
    use objc2_foundation::{NSArray, NSPointInRect, NSRect, NSRectEdge, NSSize, NSString};
    use std::cell::RefCell;
    use tauri::{async_runtime::channel, WebviewWindow};

    type Picker = (Retained<NSSharingServicePicker>, Retained<PickerDelegate>);

    thread_local! {
        static ACTIVE: RefCell<Option<Picker>> = const { RefCell::new(None) };
    }

    define_class!(
        #[unsafe(super(NSObject))]
        #[name = "NeightPlusSharePickerDelegate"]
        #[thread_kind = MainThreadOnly]
        struct PickerDelegate;

        unsafe impl NSObjectProtocol for PickerDelegate {}

        unsafe impl NSSharingServicePickerDelegate for PickerDelegate {
            #[unsafe(method(sharingServicePicker:didChooseSharingService:))]
            fn did_choose(&self, picker: &NSSharingServicePicker, _: Option<&NSSharingService>) {
                let previous = ACTIVE.with(|active| {
                    let mut active = active.borrow_mut();
                    let matches = active
                        .as_ref()
                        .is_some_and(|(shown, _)| std::ptr::eq(&**shown, picker));
                    if matches {
                        active.take()
                    } else {
                        None
                    }
                });
                if let Some((picker, delegate)) = previous {
                    // AppKit still uses the picker after this delegate callback returns.
                    let _ = Retained::autorelease_ptr(picker);
                    let _ = Retained::autorelease_ptr(delegate);
                }
            }
        }
    );

    pub async fn show(window: WebviewWindow, text: String) -> Result<(), String> {
        let (send, mut receive) = channel(1);
        let owner = window.clone();
        window
            .run_on_main_thread(move || {
                let _ = send.try_send(open(&owner, &text));
            })
            .map_err(|error| error.to_string())?;
        receive
            .recv()
            .await
            .ok_or_else(|| "The share sheet could not open.".to_string())?
    }

    fn open(window: &WebviewWindow, text: &str) -> Result<(), String> {
        let main = MainThreadMarker::new().ok_or("Sharing requires the main thread.")?;
        let raw = window.ns_window().map_err(|error| error.to_string())?;
        // Tauri owns the NSWindow, and this call runs on its main thread.
        let window = unsafe { raw.cast::<NSWindow>().as_ref() }
            .ok_or("The editor window is unavailable.")?;
        let view = window
            .contentView()
            .ok_or("The editor view is unavailable.")?;
        let text = NSString::from_str(text);
        let item: &AnyObject = &text;
        let items = NSArray::from_slice(&[item]);
        // NSString supplies plain text through NSPasteboardWriting.
        let picker = unsafe {
            NSSharingServicePicker::initWithItems(NSSharingServicePicker::alloc(), &items)
        };
        let delegate: Retained<PickerDelegate> =
            unsafe { msg_send![PickerDelegate::alloc(main), init] };
        picker.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));

        if let Some((previous, _delegate)) = ACTIVE.with(RefCell::take) {
            previous.close();
        }
        ACTIVE.with(|active| active.replace(Some((picker.clone(), delegate))));
        let point = view.convertPoint_fromView(window.mouseLocationOutsideOfEventStream(), None);
        let anchor = if NSPointInRect(point, view.bounds()) {
            NSRect::new(point, NSSize::new(1.0, 1.0))
        } else {
            view.bounds()
        };
        picker.showRelativeToRect_ofView_preferredEdge(anchor, &view, NSRectEdge::MinY);
        Ok(())
    }
}

#[cfg(target_os = "windows")]
mod desktop {
    use std::{cell::RefCell, sync::Mutex, time::Duration};
    use tauri::WebviewWindow;
    use tokio::{sync::oneshot, time::timeout};
    use windows::{
        core::{IUnknown, Interface, RuntimeName, HSTRING},
        ApplicationModel::DataTransfer::{DataRequestedEventArgs, DataTransferManager},
        Foundation::TypedEventHandler,
        Win32::{
            Foundation::HWND,
            System::WinRT::{
                RoGetActivationFactory, RoInitialize, RoUninitialize, RO_INIT_SINGLETHREADED,
            },
            UI::Shell::IDataTransferManagerInterop,
        },
    };

    thread_local! {
        static ACTIVE: RefCell<Option<ShareRequest>> = const { RefCell::new(None) };
    }

    struct ShareRequest {
        manager: DataTransferManager,
        listener: i64,
        _apartment: Apartment,
    }

    impl Drop for ShareRequest {
        fn drop(&mut self) {
            let _ = self.manager.RemoveDataRequested(self.listener);
        }
    }

    struct Apartment;

    impl Drop for Apartment {
        fn drop(&mut self) {
            // The request is created and removed on the window's UI thread.
            unsafe { RoUninitialize() };
        }
    }

    pub async fn show(window: WebviewWindow, text: String) -> Result<(), String> {
        let (started, starting) = oneshot::channel();
        let (completed, completion) = oneshot::channel();
        let owner = window.clone();
        window
            .run_on_main_thread(move || {
                let result = begin(&owner, text, completed);
                let registered = result.is_ok();
                if started.send(result).is_err() && registered {
                    clear_request();
                }
            })
            .map_err(share_error)?;
        starting.await.map_err(share_error)??;

        // Some systems can open the sheet without requesting data, so bound
        // the lifetime of the listener and pending document in that case too.
        let result = match timeout(Duration::from_secs(10), completion).await {
            Ok(Ok(result)) => result.map_err(share_error),
            _ => Err(
                "System sharing did not request the text. You can copy it from the editor.".into(),
            ),
        };
        window
            .run_on_main_thread(clear_request)
            .map_err(share_error)?;
        result
    }

    fn clear_request() {
        drop(ACTIVE.with(RefCell::take));
    }

    fn begin(
        window: &WebviewWindow,
        text: String,
        completed: oneshot::Sender<windows::core::Result<()>>,
    ) -> Result<(), String> {
        if ACTIVE.with(|active| active.borrow().is_some()) {
            return Err("Another share is already in progress.".into());
        }
        let hwnd = window.hwnd().map_err(share_error)?;
        let request = open(hwnd, text, completed).map_err(share_error)?;
        ACTIVE.with(|active| active.replace(Some(request)));
        Ok(())
    }

    fn open(
        hwnd: HWND,
        text: String,
        completed: oneshot::Sender<windows::core::Result<()>>,
    ) -> windows::core::Result<ShareRequest> {
        // This HWND belongs to the calling thread. Request the documented
        // desktop interop interface from the activation factory.
        let (apartment, interop, manager) = unsafe {
            RoInitialize(RO_INIT_SINGLETHREADED)?;
            let apartment = Apartment;
            let factory: IUnknown =
                RoGetActivationFactory(&HSTRING::from(DataTransferManager::NAME))?;
            let interop = factory.cast::<IDataTransferManagerInterop>()?;
            let manager: DataTransferManager = interop.GetForWindow(hwnd)?;
            (apartment, interop, manager)
        };
        let pending = Mutex::new(Some((HSTRING::from(&text), completed)));
        let handler = TypedEventHandler::<DataTransferManager, DataRequestedEventArgs>::new(
            move |_, args| {
                if let Some((text, completed)) =
                    pending.lock().ok().and_then(|mut item| item.take())
                {
                    let result = args.ok().and_then(|args| provide_text(args, &text));
                    let _ = completed.send(result);
                }
                // FailWithDisplayText reports a rejected payload to the share UI.
                Ok(())
            },
        );
        let listener = manager.DataRequested(&handler)?;
        let request = ShareRequest {
            manager,
            listener,
            _apartment: apartment,
        };
        unsafe { interop.ShowShareUIForWindow(hwnd)? };
        Ok(request)
    }

    fn provide_text(args: &DataRequestedEventArgs, text: &HSTRING) -> windows::core::Result<()> {
        let request = args.Request()?;
        let result = (|| {
            let data = request.Data()?;
            data.Properties()?
                .SetTitle(&HSTRING::from("NeightPlus document"))?;
            data.SetText(text)
        })();
        if result.is_err() {
            let _ = request.FailWithDisplayText(&HSTRING::from(
                "NeightPlus could not share the document text.",
            ));
        }
        result
    }

    fn share_error(error: impl std::fmt::Display) -> String {
        format!("System sharing could not open. {error}")
    }
}
